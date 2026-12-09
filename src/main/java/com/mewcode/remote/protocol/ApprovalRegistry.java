package com.mewcode.remote.protocol;

import com.mewcode.permission.PermissionReply;
import com.mewcode.permission.PermissionResponse;
import com.mewcode.tui.dialog.AskUserDialog;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 审批与追问的唯一归属：生成 id、保存待决 future、处理迟到/重复响应。
 *
 * <p>契约：docs/02-protocol/events.md §6。id 形如 {@code perm_1} / {@code ask_1}，
 * 进程内唯一；同一 id 只结算一次，第二次返回 {@code false}（REST 层映射为 409）。
 */
public final class ApprovalRegistry {

    private final AtomicLong counter = new AtomicLong();
    private final Map<String, CompletableFuture<PermissionReply>> permissionFutures = new ConcurrentHashMap<>();
    private final Map<String, CompletableFuture<Map<String, String>>> questionFutures = new ConcurrentHashMap<>();
    /** 已结算记录：刷新页面时据此把旧审批卡置灰（只保留最近 500 条）。 */
    private final Map<String, String> settledPermissions = new ConcurrentHashMap<>();
    private final Map<String, String> settledQuestions = new ConcurrentHashMap<>();

    public String registerPermission(String toolName, String description,
                                     CompletableFuture<PermissionReply> future) {
        String id = "perm_" + counter.incrementAndGet();
        permissionFutures.put(id, future);
        return id;
    }

    public String registerQuestion(List<AskUserDialog.Question> questions,
                                   CompletableFuture<Map<String, String>> future) {
        String id = "ask_" + counter.incrementAndGet();
        questionFutures.put(id, future);
        return id;
    }

    /** @return true 表示本次结算生效；false 表示 id 未知或已结算过。 */
    public boolean settlePermission(String id, PermissionReply reply) {
        CompletableFuture<PermissionReply> future = permissionFutures.remove(id);
        boolean settled = future != null && future.complete(reply);
        if (settled) {
            settledPermissions.put(id, reply.response() == PermissionResponse.ALLOW ? "allow" : "deny");
            trim(settledPermissions);
        }
        return settled;
    }

    public boolean settleQuestion(String id, Map<String, String> answers) {
        CompletableFuture<Map<String, String>> future = questionFutures.remove(id);
        boolean settled = future != null && future.complete(answers == null ? Map.of() : answers);
        if (settled) {
            settledQuestions.put(id, "answered");
            trim(settledQuestions);
        }
        return settled;
    }

    /** 已结算审批：id → allow/deny（GET 历史时回放，刷新后卡片置灰）。 */
    public Map<String, String> settledPermissionVerdicts() {
        return Map.copyOf(settledPermissions);
    }

    /** 已结算追问：id → answered。 */
    public Map<String, String> settledQuestionIds() {
        return Map.copyOf(settledQuestions);
    }

    private static void trim(Map<String, ?> map) {
        if (map.size() > 500) {
            map.clear();
        }
    }

    public boolean isPending(String id) {
        return permissionFutures.containsKey(id) || questionFutures.containsKey(id);
    }

    public int pendingCount() {
        return permissionFutures.size() + questionFutures.size();
    }

    /** 未决的 id 快照（GET /approvals 用）。 */
    public List<String> pendingIds() {
        var ids = new java.util.ArrayList<String>(permissionFutures.keySet());
        ids.addAll(questionFutures.keySet());
        return List.copyOf(ids);
    }

    /**
     * 服务关闭时把所有未决请求按"拒绝/空答案"结算，避免 Agent 线程永久阻塞。
     *
     * @return 被结算的数量
     */
    public int cancelAllPending() {
        int count = permissionFutures.size() + questionFutures.size();
        for (String id : List.copyOf(permissionFutures.keySet())) {
            settlePermission(id, PermissionReply.of(PermissionResponse.DENY));
        }
        for (String id : List.copyOf(questionFutures.keySet())) {
            settleQuestion(id, Map.of());
        }
        return count;
    }
}