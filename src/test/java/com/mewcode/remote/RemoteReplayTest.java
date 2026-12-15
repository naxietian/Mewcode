package com.mewcode.remote;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.mewcode.filehistory.FileHistory;
import com.mewcode.session.SessionManager;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * 回放帧契约测试：activate、重启恢复与 {@code /resume} 共用
 * {@link RemoteServer#replayFrames}。
 *
 * <p>锁住三件跨端约定（events.md §3.4.4 ↔ reduce.ts）：消息帧用 {@code text} 键（旧
 * {@code /resume} 实现写 {@code content}，前端只读 text，Web UI 因此显示空块）；每条回放
 * 帧带 0-based {@code record} 锚点；{@code checkpoint} 插在 recordCount 对应的消息之前，
 * {@code tool_use}/{@code tool_result} 跟在所属记录之后按序回放。
 *
 * <p>与 {@link UsageWiringTest} 一致，只测纯逻辑、不起 Javalin：帧生成是"消息 + 快照进、
 * 帧序列出"的纯函数，handler 只是把它接到 {@code publish} 上。
 */
class RemoteReplayTest {

    private final List<Map.Entry<String, Map<String, Object>>> frames = new ArrayList<>();

    private void replay(List<SessionManager.SessionMessage> messages,
                        List<FileHistory.Snapshot> snapshots) {
        RemoteServer.replayFrames(messages, snapshots, (type, data) -> frames.add(Map.entry(type, data)));
    }

    private static SessionManager.SessionMessage user(String text) {
        return new SessionManager.SessionMessage("user", text, 0);
    }

    private static SessionManager.SessionMessage assistant(String text) {
        return new SessionManager.SessionMessage("assistant", text, 0);
    }

    private static FileHistory.Snapshot snapshot(long id, int recordCount) {
        Map<String, FileHistory.Backup> backups = new LinkedHashMap<>();
        backups.put("D:/proj/A.java", new FileHistory.Backup("a@v1", 1));
        return new FileHistory.Snapshot(id, 0, recordCount, "u" + id, backups, Instant.ofEpochMilli(1000 + id));
    }

    private List<String> types() {
        return frames.stream().map(Map.Entry::getKey).toList();
    }

    @Test
    void messageFramesUseTextKeyAndRecordAnchors() {
        replay(List.of(user("hi"), assistant("hello")), List.of());

        assertEquals(List.of("replay_user", "replay_assistant"), types());
        assertEquals("hi", frames.get(0).getValue().get("text"));
        assertEquals(0, frames.get(0).getValue().get("record"));
        assertEquals("hello", frames.get(1).getValue().get("text"));
        assertEquals(1, frames.get(1).getValue().get("record"));
        // 旧 /resume 写 {"content": ...}：前端 reduce 只读 text，会渲染成空块
        assertTrue(frames.stream().noneMatch(f -> f.getValue().containsKey("content")));
    }

    @Test
    void toolBlocksFollowTheirRecordInOrder() {
        var toolUse = new SessionManager.ToolUseRecord("t1", "Read", Map.of("path", "A.java"));
        var toolResult = new SessionManager.ToolResultRecord("t1", "ok", false);
        replay(List.of(user("hi"),
                        new SessionManager.SessionMessage("assistant", null, "读一下", 0,
                                List.of(toolUse), List.of(toolResult))),
                List.of());

        assertEquals(List.of("replay_user", "replay_assistant", "tool_use", "tool_result"), types());
        assertEquals(1, frames.get(2).getValue().get("record"));
        assertEquals("t1", frames.get(2).getValue().get("toolId"));
        assertEquals("Read", frames.get(2).getValue().get("toolName"));
        assertEquals(1, frames.get(3).getValue().get("record"));
        assertEquals("ok", frames.get(3).getValue().get("output"));
        assertEquals(false, frames.get(3).getValue().get("isError"));
    }

    @Test
    void checkpointIsEmittedBeforeTheMessageAtRecordCount() {
        replay(List.of(user("a"), assistant("b"), user("c")), List.of(snapshot(7, 1)));

        assertEquals(List.of("replay_user", "checkpoint", "replay_assistant", "replay_user"), types());
        Map<String, Object> checkpoint = frames.get(1).getValue();
        assertEquals(7L, checkpoint.get("id"));
        assertEquals(1, checkpoint.get("recordCount"));
        assertEquals("u7", checkpoint.get("userText"));
        assertEquals(1007L, checkpoint.get("ts"));
        assertEquals(List.of("D:/proj/A.java"), checkpoint.get("files"));
    }

    @Test
    void leftoverCheckpointsAreAppendedAfterTheLastRecord() {
        // 压缩后记录数可能小于 recordCount：对不上的检查点统一补在末尾，不能丢
        replay(List.of(user("a")), List.of(snapshot(3, 9)));

        assertEquals(List.of("replay_user", "checkpoint"), types());
        assertEquals(3L, frames.get(1).getValue().get("id"));
    }

    @Test
    void checkpointsAreSortedByRecordCount() {
        // FileHistory 落盘顺序不保证按记录排序；回放必须先排好再按位置插入
        replay(List.of(user("a"), assistant("b")), List.of(snapshot(2, 1), snapshot(1, 0)));

        assertEquals(List.of("checkpoint", "replay_user", "checkpoint", "replay_assistant"), types());
        assertEquals(1L, frames.get(0).getValue().get("id"));
        assertEquals(2L, frames.get(2).getValue().get("id"));
    }
}