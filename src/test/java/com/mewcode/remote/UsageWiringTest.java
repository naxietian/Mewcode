package com.mewcode.remote;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.mewcode.session.SessionManager;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * Task 6 接线验收：UsageEvent（run 累计值）→ 每轮增量落 usage sidecar → `/usage` 汇总。
 *
 * <p>与 {@link TodoWiringTest} 一致，只测数据链路、不起 Javalin。REST handler 的响应体由
 * {@link RemoteServer#usageReport(String, String)} 产出，因此断言它就等于断言 handler 输出
 * （路由本身只是一行 {@code ctx.json(usageReport(workDir, id))}，没有额外逻辑可测）。
 */
class UsageWiringTest {

    @TempDir
    Path tempDir;

    /** 只用构造器搭一个空壳 server：构造器只存配置，不启动线程/端口。 */
    private static RemoteServer server() {
        return new RemoteServer(List.of(), List.of(), List.of(), "127.0.0.1:0", false, true);
    }

    @Test
    void usageDeltaClampsAtZero() {
        assertEquals(100, RemoteServer.usageDelta(100, 0));
        assertEquals(60, RemoteServer.usageDelta(160, 100));
        // 累计值回退（重试/换基线）：增量钳到 0，不能写负数
        assertEquals(0, RemoteServer.usageDelta(40, 100));
        assertEquals(0, RemoteServer.usageDelta(0, 0));
    }

    @Test
    void cumulativeUsageEventsBecomePerTurnDeltas() throws Exception {
        String wd = tempDir.toString();
        RemoteServer server = server();
        server.resetUsageRun();

        // 同一 run 内两次累计值：100/20 与 160/35 → 落盘应为 (100,20) 与 (60,15)
        server.recordUsage(wd, "s1", 100, 20);
        server.recordUsage(wd, "s1", 160, 35);

        var rows = SessionManager.loadUsage(wd, "s1");
        assertEquals(2, rows.size());
        assertEquals(1, rows.get(0).turn());
        assertEquals(100, rows.get(0).input());
        assertEquals(20, rows.get(0).output());
        assertEquals(2, rows.get(1).turn());
        assertEquals(60, rows.get(1).input());
        assertEquals(15, rows.get(1).output());
        // 增量求和 == 最后一次累计值
        assertEquals(160, rows.stream().mapToInt(SessionManager.UsageRecord::input).sum());
        assertEquals(35, rows.stream().mapToInt(SessionManager.UsageRecord::output).sum());
    }

    @Test
    void resetUsageRunClearsBaselineButKeepsSessionTurnSequence() throws Exception {
        String wd = tempDir.toString();
        RemoteServer server = server();
        server.resetUsageRun();
        server.recordUsage(wd, "s2", 100, 20);

        // 下一次 agent.run：累计值从新 run 的 0 重新计，不把上一 run 的 100/20 再算进来
        server.resetUsageRun();
        server.recordUsage(wd, "s2", 30, 5);
        // 同一 run 内累计值回退（如重试）：增量记 0，采样行照写
        server.recordUsage(wd, "s2", 10, 2);

        var rows = SessionManager.loadUsage(wd, "s2");
        assertEquals(3, rows.size());
        assertEquals(100, rows.get(0).input());
        assertEquals(30, rows.get(1).input());
        assertEquals(5, rows.get(1).output());
        assertEquals(0, rows.get(2).input());
        assertEquals(0, rows.get(2).output());
        // 会话级序号跨 run 单调递增（不因 resetUsageRun 重号）
        assertEquals(1, rows.get(0).turn());
        assertEquals(2, rows.get(1).turn());
        assertEquals(3, rows.get(2).turn());
        assertTrue(rows.stream().allMatch(r -> r.input() >= 0 && r.output() >= 0));
    }

    @Test
    @SuppressWarnings("unchecked")
    void usageReportSerializesTurnsAndTotals() throws Exception {
        String wd = tempDir.toString();
        RemoteServer server = server();
        server.resetUsageRun();
        server.recordUsage(wd, "s3", 100, 20);
        server.recordUsage(wd, "s3", 160, 35);

        Map<String, Object> report = RemoteServer.usageReport(wd, "s3");
        List<Map<String, Object>> turns = (List<Map<String, Object>>) report.get("turns");
        Map<String, Object> totals = (Map<String, Object>) report.get("totals");

        assertEquals(2, turns.size());
        assertEquals(1, ((Number) turns.get(0).get("turn")).intValue());
        assertEquals(100, ((Number) turns.get(0).get("input")).intValue());
        assertEquals(20, ((Number) turns.get(0).get("output")).intValue());
        assertEquals(2, ((Number) turns.get(1).get("turn")).intValue());
        assertEquals(60, ((Number) turns.get(1).get("input")).intValue());
        assertEquals(15, ((Number) turns.get(1).get("output")).intValue());
        assertEquals(160, ((Number) totals.get("input")).intValue());
        assertEquals(35, ((Number) totals.get("output")).intValue());
    }

    @Test
    @SuppressWarnings("unchecked")
    void usageReportIsEmptyForUnknownSession() {
        String wd = tempDir.toString();
        Map<String, Object> report = RemoteServer.usageReport(wd, "never-existed");
        List<Map<String, Object>> turns = (List<Map<String, Object>>) report.get("turns");
        Map<String, Object> totals = (Map<String, Object>) report.get("totals");

        // 缺失 sidecar → 200 语义的空 payload，不是 404
        assertEquals(List.of(), turns);
        assertEquals(0, ((Number) totals.get("input")).intValue());
        assertEquals(0, ((Number) totals.get("output")).intValue());
    }

    @Test
    void reseedUsageTurnContinuesAfterExistingRows() throws Exception {
        String wd = tempDir.toString();
        RemoteServer first = server();
        first.resetUsageRun();
        first.recordUsage(wd, "s4", 100, 10);
        first.recordUsage(wd, "s4", 200, 20);
        first.recordUsage(wd, "s4", 300, 30);

        // 模拟 /resume 切到 s4：新实例计数器从 0 开始，必须先按 sidecar 续号，
        // 否则下一行 turn=1 会与历史行重号（/usage 出现重复 turn）。
        RemoteServer resumed = server();
        resumed.reseedUsageTurn(wd, "s4");
        resumed.recordUsage(wd, "s4", 50, 5);

        var rows = SessionManager.loadUsage(wd, "s4");
        assertEquals(4, rows.size());
        assertEquals(List.of(1, 2, 3, 4), rows.stream().map(SessionManager.UsageRecord::turn).toList());
        assertEquals(50, rows.get(3).input());
        assertEquals(5, rows.get(3).output());
    }

    @Test
    void reseedUsageTurnStartsAtOneForEmptySession() throws Exception {
        String wd = tempDir.toString();
        RemoteServer server = server();
        server.reseedUsageTurn(wd, "brand-new");
        server.recordUsage(wd, "brand-new", 7, 3);

        var rows = SessionManager.loadUsage(wd, "brand-new");
        assertEquals(1, rows.size());
        assertEquals(1, rows.get(0).turn());
        assertEquals(7, rows.get(0).input());
        assertEquals(3, rows.get(0).output());
    }
}
