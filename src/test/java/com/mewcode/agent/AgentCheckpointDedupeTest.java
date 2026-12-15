package com.mewcode.agent;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

import com.mewcode.conversation.ConversationManager;
import com.mewcode.filehistory.FileHistory;
import com.mewcode.llm.LlmClient;
import com.mewcode.llm.StreamEvent;
import com.mewcode.tool.ToolRegistry;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * checkpoint 的发射边界，驱动真实 agentLoop（脚本化 client，不需要模型/网络）：
 * 去重必须按「本次 run」记账，且快照失败不能卡住回合收尾。
 */
class AgentCheckpointDedupeTest {

    /** 按脚本逐轮返回事件的假客户端。 */
    static class ScriptedClient implements LlmClient {
        private final List<List<StreamEvent>> scripts;
        private int callIdx;

        ScriptedClient(List<List<StreamEvent>> scripts) { this.scripts = scripts; }

        @Override
        public BlockingQueue<StreamEvent> stream(ConversationManager conv, List<Map<String, Object>> tools) {
            var q = new LinkedBlockingQueue<StreamEvent>();
            q.addAll(callIdx < scripts.size()
                    ? scripts.get(callIdx++)
                    : List.of(new StreamEvent.TextDelta("no more"),
                              new StreamEvent.StreamEnd("end_turn", 1, 1)));
            return q;
        }

        @Override
        public void setSystemPrompt(String prompt) {}
    }

    private static List<StreamEvent> endTurn() {
        return List.of(new StreamEvent.TextDelta("done"), new StreamEvent.StreamEnd("end_turn", 1, 1));
    }

    /** 逐条收事件直到 LoopComplete；超时 fail 并把已收事件带出来。 */
    private static List<AgentEvent> drainUntilLoopComplete(Agent agent, ConversationManager conv)
            throws Exception {
        BlockingQueue<AgentEvent> q = agent.run(conv);
        var seen = new ArrayList<AgentEvent>();
        long deadline = System.currentTimeMillis() + 10_000;
        while (System.currentTimeMillis() < deadline) {
            AgentEvent ev = q.poll(200, TimeUnit.MILLISECONDS);
            if (ev == null) continue;
            seen.add(ev);
            if (ev instanceof AgentEvent.LoopComplete) return seen;
        }
        fail("agent did not emit LoopComplete in time; events=" + seen);
        return seen; // unreachable, keeps the compiler happy
    }

    private static long count(List<AgentEvent> events, Class<?> type) {
        return events.stream().filter(type::isInstance).count();
    }

    private static Agent agentFor(LlmClient client, Path dir, FileHistory fh) {
        var agent = new Agent(client, new ToolRegistry(), "anthropic",
                new com.mewcode.config.ProviderConfig());
        agent.setWorkDir(dir.toString());
        agent.setFileHistory(fh);
        return agent;
    }

    /** 快照必炸的 FileHistory：用来验证旁路故障不会 escalate。 */
    private static FileHistory explodingFileHistory(Path dir, String sessionId) {
        return new FileHistory(dir.toString(), sessionId) {
            @Override
            public synchronized FileHistory.Snapshot makeSnapshot(
                    int messageIndex, int recordCount, String userText) {
                throw new IllegalStateException("snapshot blew up");
            }
        };
    }

    @Test
    void twoRunsEndingAtSameIterationEachEmitOneCheckpoint(@TempDir Path dir) throws Exception {
        // 两个回合都由第 1 次迭代收尾：去重状态若挂在 Agent 字段上，第二个回合会被挡掉。
        var client = new ScriptedClient(List.of(endTurn(), endTurn()));
        var fh = new FileHistory(dir.toString(), "session-1");
        var agent = agentFor(client, dir, fh);
        var conv = new ConversationManager();

        conv.addUserMessage("第一个回合");
        var first = drainUntilLoopComplete(agent, conv);
        assertEquals(1, count(first, AgentEvent.CheckpointEvent.class),
                "第一回合应恰好发 1 个 checkpoint；events=" + first);

        conv.addUserMessage("第二个回合");
        var second = drainUntilLoopComplete(agent, conv);
        assertEquals(1, count(second, AgentEvent.CheckpointEvent.class),
                "第二回合同样在迭代 1 收尾时也必须发 checkpoint；events=" + second);

        assertEquals(2, fh.getSnapshots().size(), "两个回合应落两个快照");
        assertEquals(List.of("第一个回合", "第二个回合"),
                fh.getSnapshots().stream().map(FileHistory.Snapshot::userText).toList());
    }

    @Test
    void snapshotFailureOnTerminalTurnStillEmitsLoopComplete(@TempDir Path dir) throws Exception {
        var agent = agentFor(new ScriptedClient(List.of(endTurn())), dir,
                explodingFileHistory(dir, "session-2"));
        var conv = new ConversationManager();
        conv.addUserMessage("hi");

        var events = drainUntilLoopComplete(agent, conv);
        assertEquals(0, count(events, AgentEvent.CheckpointEvent.class),
                "快照失败时不该发 checkpoint; events=" + events);
        assertEquals(0, count(events, AgentEvent.ErrorEvent.class),
                "快照是旁路，失败不应升级成 ErrorEvent; events=" + events);
        assertTrue(events.stream().anyMatch(
                        e -> e instanceof AgentEvent.LoopComplete lc && lc.totalTurns() == 1),
                "正常收尾的 LoopComplete(1) 必须发出; events=" + events);
    }

    @Test
    void snapshotFailureInFinallyStillEmitsLoopComplete(@TempDir Path dir) throws Exception {
        // client 直接抛异常 → 走 catch + finally 兜底路径，正常分支的 checkpoint 没跑过。
        LlmClient exploding = new LlmClient() {
            @Override
            public BlockingQueue<StreamEvent> stream(
                    ConversationManager conv, List<Map<String, Object>> tools) {
                throw new IllegalStateException("stream blew up");
            }

            @Override
            public void setSystemPrompt(String prompt) {}
        };
        var agent = agentFor(exploding, dir, explodingFileHistory(dir, "session-3"));
        var conv = new ConversationManager();
        conv.addUserMessage("hi");

        var events = drainUntilLoopComplete(agent, conv);
        assertTrue(events.stream().anyMatch(
                        e -> e instanceof AgentEvent.LoopComplete lc && lc.totalTurns() == 0),
                "finally 里的快照失败不能吞掉 LoopComplete(0); events=" + events);
        assertEquals(0, count(events, AgentEvent.CheckpointEvent.class));
    }
}
