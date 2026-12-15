package com.mewcode.session;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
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
        assertEquals(1, match.record(), "record 是 loadSession 下标，第二条记录为 1");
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

    @Test
    void recordIndexMatchesLoadSessionSkippedLines(@TempDir Path tempDir) throws Exception {
        // loadSession 会跳过空行、坏行、既无文本又无工具块的记录；record 下标必须与它一致，
        // 否则 Task 9 的“搜索跳转”会落到错误的记录上。
        String wd = tempDir.toString();
        Path dir = Files.createDirectories(tempDir.resolve(".mewcode").resolve("sessions"));
        Files.writeString(dir.resolve("align.jsonl"), """
                {"role":"user","content":"第一条"}

                {"role":"assistant",
                {"role":"assistant","content":""}
                {"role":"user","content":"回滚在这里"}
                """);
        // 带工具块的记录没有文本，但 loadSession 会保留 → 也必须占一个下标
        Files.writeString(dir.resolve("align2.jsonl"), """
                {"role":"user","content":"开始"}
                {"role":"assistant","content":"","tool_uses":[{"tool_use_id":"t1","tool_name":"Read","arguments":{}}]}
                {"role":"user","content":"回滚在工具之后"}
                """);

        List<SessionManager.SessionMessage> messages = SessionManager.loadSession(wd, "align");
        assertEquals(2, messages.size(), "空行/坏行/空 assistant 记录都不产出");
        int expected = -1;
        for (int i = 0; i < messages.size(); i++) {
            if (messages.get(i).content().contains("回滚")) expected = i;
        }
        assertEquals(1, expected, "真实消息在 loadSession 里的下标应为 1");
        var hit = SessionSearch.search(wd, "回滚", 10).stream()
                .filter(h -> h.sessionId().equals("align")).findFirst().orElseThrow();
        assertEquals(expected, hit.matches().get(0).record());

        List<SessionManager.SessionMessage> withTools = SessionManager.loadSession(wd, "align2");
        assertEquals(3, withTools.size(), "带工具块的无文本记录 loadSession 会保留");
        int expectedWithTools = -1;
        for (int i = 0; i < withTools.size(); i++) {
            if (withTools.get(i).content().contains("回滚")) expectedWithTools = i;
        }
        assertEquals(2, expectedWithTools);
        var toolHit = SessionSearch.search(wd, "回滚", 10).stream()
                .filter(h -> h.sessionId().equals("align2")).findFirst().orElseThrow();
        assertEquals(expectedWithTools, toolHit.matches().get(0).record());
    }

    @Test
    void toleratesNullJsonLineAndExpandingLowercase(@TempDir Path tempDir) throws Exception {
        String wd = tempDir.toString();
        Path dir = Files.createDirectories(tempDir.resolve(".mewcode").resolve("sessions"));
        // 字面量 null 会让 MAPPER.readValue 返回 null：不能 NPE，也不占 record 下标
        Files.writeString(dir.resolve("nullline.jsonl"),
                "null\n{\"role\":\"user\",\"content\":\"回滚 null 行\"}\n");
        var nullHit = SessionSearch.search(wd, "回滚", 10).stream()
                .filter(h -> h.sessionId().equals("nullline")).findFirst().orElseThrow();
        assertEquals(0, nullHit.matches().get(0).record(), "null 行不算记录");

        // U+0130 小写后长度翻倍（成为两个字符），命中下标会超过原文长度；
        // 片段必须把下标夹回 [0, content.length()]，否则会 500
        String turkish = "İ".repeat(30) + "rollback";
        Files.writeString(dir.resolve("turkish.jsonl"),
                "{\"role\":\"assistant\",\"content\":\"" + turkish + "\"}\n");
        var turkishHit = SessionSearch.search(wd, "rollback", 10).stream()
                .filter(h -> h.sessionId().equals("turkish")).findFirst().orElseThrow();
        assertEquals(1, turkishHit.matches().size(), "命中不能因下标越界而抛异常");
    }

    @Test
    void matchesMixedCaseAsciiQuery(@TempDir Path tempDir) throws Exception {
        String wd = tempDir.toString();
        SessionManager.saveMessage(wd, "case", "assistant", "Rollback DONE");

        var hit = SessionSearch.search(wd, "rollback", 10).stream()
                .filter(h -> h.sessionId().equals("case")).findFirst().orElseThrow();
        var match = hit.matches().get(0);
        assertEquals(0, match.record());
        assertTrue(match.snippet().contains("【Rollback】"),
                "大小写不敏感命中，片段按原文高亮，实际=" + match.snippet());
    }

    @Test
    void breaksMtimeTiesByFileName(@TempDir Path tempDir) throws Exception {
        String wd = tempDir.toString();
        Path dir = Files.createDirectories(tempDir.resolve(".mewcode").resolve("sessions"));
        FileTime same = FileTime.fromMillis(1_700_000_000_000L);
        for (String name : List.of("b.jsonl", "a.jsonl")) {
            Path file = dir.resolve(name);
            Files.writeString(file, "{\"role\":\"user\",\"content\":\"回滚\"}\n");
            Files.setLastModifiedTime(file, same);
        }

        var hits = SessionSearch.search(wd, "回滚", 10);
        assertEquals(2, hits.size());
        assertEquals(List.of("a", "b"),
                hits.stream().map(SessionSearch.Hit::sessionId).toList(),
                "mtime 相同按文件名稳定排序");
    }
}