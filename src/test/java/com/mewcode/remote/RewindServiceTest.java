package com.mewcode.remote;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mewcode.conversation.ConversationManager;
import com.mewcode.filehistory.FileHistory;
import com.mewcode.session.SessionManager;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.NoSuchElementException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 回滚执行器：三模式语义 + 预览状态。 */
class RewindServiceTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    /** 照抄 SessionManager.saveMessage/saveRecord 写出的单行 JSON，保证 recordCount/loadSession 口径一致。 */
    private static void sessionSave(Path workDir, String sessionId, String role, String content) throws IOException {
        Path dir = workDir.resolve(".mewcode").resolve("sessions");
        Files.createDirectories(dir);
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("role", role);
        line.put("content", content);
        line.put("ts", Instant.now().getEpochSecond());
        Files.writeString(dir.resolve(sessionId + ".jsonl"),
                MAPPER.writeValueAsString(line) + System.lineSeparator(),
                StandardOpenOption.CREATE, StandardOpenOption.APPEND);
    }

    @Test
    void rewindCodeAndConversationTruncatesJsonlAndRestoresFile(@TempDir Path tempDir) throws Exception {
        String sid = "s1";
        Path file = tempDir.resolve("notes.txt");
        Files.writeString(file, "v1");

        FileHistory fh = new FileHistory(tempDir.toString(), sid);
        fh.trackEdit(file.toString());

        // 检查点就落在第 2 条记录之后
        sessionSave(tempDir, sid, "user", "第一轮");
        sessionSave(tempDir, sid, "assistant", "回答一");
        var snapshot = fh.makeSnapshot(1, 2, "第一轮");

        // 检查点之后：文件被改写，会话又多了 4 条记录（共 6 条）
        Files.writeString(file, "v2");
        fh.trackEdit(file.toString());
        sessionSave(tempDir, sid, "user", "第二轮");
        sessionSave(tempDir, sid, "assistant", "回答二");
        sessionSave(tempDir, sid, "user", "第三轮");
        sessionSave(tempDir, sid, "assistant", "回答三");
        assertEquals(6, SessionManager.recordCount(tempDir.toString(), sid));

        var conversation = new ConversationManager();
        var service = new RewindService(tempDir.toString(), sid, conversation, fh);
        var result = service.rewind(snapshot.id(), RewindService.RewindMode.CODE_AND_CONVERSATION);

        assertEquals("v1", Files.readString(file));
        assertEquals(2, result.truncatedRecords());
        assertEquals(2, SessionManager.recordCount(tempDir.toString(), sid));
        assertEquals(1, fh.size());
        assertNotNull(result.conversation());
        assertEquals(2, result.conversation().getMessages().size());
    }

    @Test
    void conversationOnlyKeepsFilesAndCodeOnlyKeepsJsonl(@TempDir Path tempDir) throws Exception {
        // conversation_only：只截断会话，不动磁盘文件
        String convSid = "conv-only";
        Path convFile = tempDir.resolve("conv.txt");
        Files.writeString(convFile, "v1");
        FileHistory convHistory = new FileHistory(tempDir.toString(), convSid);
        convHistory.trackEdit(convFile.toString());
        sessionSave(tempDir, convSid, "user", "第一轮");
        sessionSave(tempDir, convSid, "assistant", "回答一");
        var convSnapshot = convHistory.makeSnapshot(1, 2, "第一轮");
        Files.writeString(convFile, "v2");
        sessionSave(tempDir, convSid, "user", "第二轮");
        sessionSave(tempDir, convSid, "assistant", "回答二");
        // 检查点之后还有一个更新的检查点：只回滚会话时它也应被丢弃
        convHistory.makeSnapshot(2, 4, "第二轮");

        var convResult = new RewindService(tempDir.toString(), convSid,
                new ConversationManager(), convHistory)
                .rewind(convSnapshot.id(), RewindService.RewindMode.CONVERSATION_ONLY);

        assertEquals("v2", Files.readString(convFile));
        assertEquals(2, SessionManager.recordCount(tempDir.toString(), convSid));
        assertEquals(2, convResult.truncatedRecords());
        assertEquals(1, convHistory.size(), "CONVERSATION_ONLY 也要丢弃回滚点之后的快照");

        // code_only：只恢复文件，不动会话 JSONL
        String codeSid = "code-only";
        Path codeFile = tempDir.resolve("code.txt");
        Files.writeString(codeFile, "v1");
        FileHistory codeHistory = new FileHistory(tempDir.toString(), codeSid);
        codeHistory.trackEdit(codeFile.toString());
        sessionSave(tempDir, codeSid, "user", "第一轮");
        sessionSave(tempDir, codeSid, "assistant", "回答一");
        var codeSnapshot = codeHistory.makeSnapshot(1, 2, "第一轮");
        Files.writeString(codeFile, "v2");
        sessionSave(tempDir, codeSid, "user", "第二轮");
        sessionSave(tempDir, codeSid, "assistant", "回答二");
        var codeConv = SessionManager.rebuildConversation(SessionManager.loadSession(tempDir.toString(), codeSid));

        var codeResult = new RewindService(tempDir.toString(), codeSid, codeConv, codeHistory)
                .rewind(codeSnapshot.id(), RewindService.RewindMode.CODE_ONLY);

        assertEquals("v1", Files.readString(codeFile));
        assertEquals(4, SessionManager.recordCount(tempDir.toString(), codeSid));
        assertEquals(0, codeResult.truncatedRecords());
        assertEquals(4, codeResult.conversation().getMessages().size(), "CODE_ONLY 不动内存对话");
        assertSame(codeConv, codeResult.conversation());
    }

    @Test
    void rewindResetsLtmInjectionFlagSoReminderIsReinjected(@TempDir Path tempDir) throws Exception {
        String sid = "ltm";
        Path file = tempDir.resolve("ltm.txt");
        Files.writeString(file, "v1");
        FileHistory fh = new FileHistory(tempDir.toString(), sid);
        fh.trackEdit(file.toString());

        sessionSave(tempDir, sid, "user", "第一轮");
        sessionSave(tempDir, sid, "assistant", "回答一");
        var snapshot = fh.makeSnapshot(1, 2, "第一轮");
        sessionSave(tempDir, sid, "user", "第二轮");

        // 模拟 Agent 每轮注入的 <system-reminder>：只存在于内存，不写 JSONL
        var conv = new ConversationManager();
        conv.injectLongTermMemory("INSTR-BEFORE", null, null);
        assertEquals(1, conv.getMessages().size());

        var result = new RewindService(tempDir.toString(), sid, conv, fh)
                .rewind(snapshot.id(), RewindService.RewindMode.CONVERSATION_ONLY);
        assertEquals(2, result.conversation().getMessages().size(), "重建后历史来自 JSONL，提醒已不在其中");

        // 标记若未重置，Agent 之后每轮都会跳过注入，项目指令/技能就此丢失
        conv.injectLongTermMemory("INSTR-AFTER", null, null);
        assertEquals(3, conv.getMessages().size());
        assertTrue(conv.getMessages().get(0).getContent().contains("INSTR-AFTER"));
    }

    @Test
    void previewReportsModifiedAndDeleted(@TempDir Path tempDir) throws Exception {
        String sid = "preview";
        Path modified = tempDir.resolve("modified.txt");
        Path deleted = tempDir.resolve("deleted.txt");
        Files.writeString(modified, "v1");
        Files.writeString(deleted, "gone");

        FileHistory fh = new FileHistory(tempDir.toString(), sid);
        fh.trackEdit(modified.toString());
        fh.trackEdit(deleted.toString());
        var snapshot = fh.makeSnapshot(0, 0, "检查点");

        Files.writeString(modified, "v2");
        Files.delete(deleted);

        var service = new RewindService(tempDir.toString(), sid, new ConversationManager(), fh);
        var preview = service.preview(snapshot.id());

        assertTrue(preview.isPresent());
        Map<String, String> statusByPath = new LinkedHashMap<>();
        for (var file : preview.get().files()) {
            statusByPath.put(file.path(), file.status());
        }
        assertEquals("modified", statusByPath.get(modified.toString()));
        assertEquals("deleted", statusByPath.get(deleted.toString()));
        assertEquals(2, preview.get().files().size());
        assertEquals("检查点", preview.get().userText());

        // 过期检查点（从未存在）→ empty；回滚时则抛 snapshot_expired
        assertFalse(service.preview(404L).isPresent());
        var missing = assertThrows(NoSuchElementException.class,
                () -> service.rewind(404L, RewindService.RewindMode.CODE_AND_CONVERSATION));
        assertEquals("snapshot_expired", missing.getMessage());
        assertEquals(RewindService.RewindMode.CONVERSATION_ONLY,
                RewindService.RewindMode.fromWire("conversation_only"));
        assertThrows(IllegalArgumentException.class, () -> RewindService.RewindMode.fromWire("nonsense"));
    }
}
