package com.mewcode.session;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 跨会话全文搜索：多会话命中、侧车排除、空查询、片段与记录下标、limit 收敛。 */
class SessionSearchTest {

    @Test
    void findsMatchesAcrossSessionsAndSkipsSidecars(@TempDir Path tempDir) throws Exception {
        String wd = tempDir.toString();
        SessionManager.saveMessage(wd, "s1", "user", "帮我把回滚做出来");
        SessionManager.saveMessage(wd, "s1", "assistant", "好的，先做快照");
        SessionManager.saveMessage(wd, "s2", "user", "搜索命中回滚关键字");
        SessionManager.saveUsage(wd, "s2", 1, 10, 5);

        // 侧车/非会话文件里也放关键词：它们不是对话记录，不能出现在结果里
        Path dir = tempDir.resolve(".mewcode").resolve("sessions");
        Files.writeString(dir.resolve("s3.usage.jsonl"), "{\"role\":\"user\",\"content\":\"回滚\"}\n");
        Files.writeString(dir.resolve("s4.todos.json"), "{\"content\":\"回滚\"}\n");

        var hits = SessionSearch.search(wd, "回滚", 50);
        assertEquals(2, hits.size());
        assertTrue(hits.stream().anyMatch(h -> h.sessionId().equals("s1")));
        assertEquals(1, hits.get(0).matches().size());
        assertTrue(hits.stream().noneMatch(h -> h.sessionId().contains("usage")));
        assertTrue(hits.stream().noneMatch(h -> h.sessionId().contains("todos")));

        assertEquals(0, SessionSearch.search(wd, "不存在的词", 50).size());
        assertEquals(List.of(), SessionSearch.search(wd, "", 50));
        assertEquals(List.of(), SessionSearch.search(wd, "   ", 50));
    }

    @Test
    void snippetContainsQueryAndRecordIndex(@TempDir Path tempDir) throws Exception {
        // 120 字源文本：关键词放中间，验证片段被裁剪但仍含关键词
        String wd = tempDir.toString();
        String source = "甲".repeat(59) + "回滚" + "乙".repeat(59);
        assertEquals(120, source.length());
        SessionManager.saveMessage(wd, "snip", "user", "第一句");
        SessionManager.saveMessage(wd, "snip", "assistant", source);

        var hits = SessionSearch.search(wd, "回滚", 10);
        assertEquals(1, hits.size());
        assertEquals("第一句", hits.get(0).title(), "标题取第一条 user 记录");

        var match = hits.get(0).matches().get(0);
        assertTrue(match.snippet().contains("【回滚】"));
        assertTrue(match.snippet().length() < source.length(),
                "片段必须短于 120 字源文本，实际=" + match.snippet().length());
        assertTrue(match.snippet().startsWith("…"), "前文被裁剪应有省略号");
        assertTrue(match.snippet().endsWith("…"), "后文被裁剪应有省略号");
        assertEquals(1, match.record(), "record 是 0 基行号，第二条记录为 1");
        assertEquals("assistant", match.role());
        assertFalse(match.snippet().isBlank());
    }

    @Test
    void clampsLimitAndCapsMatchesPerSession(@TempDir Path tempDir) throws Exception {
        String wd = tempDir.toString();
        for (int i = 0; i < 3; i++) {
            SessionManager.saveMessage(wd, "h" + i, "user", "回滚第" + i + "次");
        }
        // 同一会话 4 条命中 → 每会话最多 3 条 Match
        for (int i = 0; i < 4; i++) {
            SessionManager.saveMessage(wd, "multi", "user", "多次回滚记录 " + i);
        }

        assertEquals(1, SessionSearch.search(wd, "回滚", 0).size(), "limit 0 clamp 到 1");
        assertEquals(1, SessionSearch.search(wd, "回滚", -5).size(), "limit 负数 clamp 到 1");
        assertEquals(2, SessionSearch.search(wd, "回滚", 2).size());
        assertEquals(4, SessionSearch.search(wd, "回滚", 500).size(), "共 4 个会话，limit 500 用不完");
        assertEquals(3, SessionSearch.search(wd, "回滚", 50).stream()
                .filter(h -> h.sessionId().equals("multi"))
                .findFirst().orElseThrow().matches().size(), "每会话最多 3 条");
    }
}