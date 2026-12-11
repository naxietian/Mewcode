package com.mewcode.remote.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.mewcode.permission.PermissionReply;
import com.mewcode.permission.PermissionResponse;
import com.mewcode.tui.dialog.AskUserDialog;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

/** 契约：docs/02-protocol/events.md §6（审批生命周期）。 */
class ApprovalRegistryTest {

    private final ApprovalRegistry registry = new ApprovalRegistry();

    @Test
    void permissionIdsAreUniqueAndPrefixed() {
        String a = registry.registerPermission("Bash", "ls", new CompletableFuture<>());
        String b = registry.registerPermission("Bash", "ls", new CompletableFuture<>());

        assertTrue(a.startsWith("perm_"));
        assertNotEquals(a, b);
    }

    @Test
    void settlePermissionCompletesFutureExactlyOnce() throws Exception {
        var future = new CompletableFuture<PermissionReply>();
        String id = registry.registerPermission("Bash", "ls", future);

        assertTrue(registry.settlePermission(id, PermissionReply.of(PermissionResponse.ALLOW)));
        assertFalse(registry.settlePermission(id, PermissionReply.of(PermissionResponse.DENY)),
                "同一 id 只结算一次（REST 层据此返回 409）");

        assertEquals(PermissionResponse.ALLOW, future.get(1, TimeUnit.SECONDS).response());
        assertFalse(registry.isPending(id));
    }

    @Test
    void unknownIdIsNotSettled() {
        assertFalse(registry.settlePermission("perm_999", PermissionReply.of(PermissionResponse.ALLOW)));
    }

    @Test
    void questionIdsShareTheSameCounter() throws Exception {
        var future = new CompletableFuture<Map<String, String>>();
        String id = registry.registerQuestion(List.of(), future);

        assertTrue(id.startsWith("ask_"));
        assertTrue(registry.settleQuestion(id, Map.of("q1", "A")));
        assertEquals(Map.of("q1", "A"), future.get(1, TimeUnit.SECONDS));
        assertFalse(registry.settleQuestion(id, Map.of()));
    }

    @Test
    void nullAnswersBecomeEmptyMap() throws Exception {
        var future = new CompletableFuture<Map<String, String>>();
        String id = registry.registerQuestion(List.of(), future);

        registry.settleQuestion(id, null);
        assertEquals(Map.of(), future.get(1, TimeUnit.SECONDS));
    }

    @Test
    void settledVerdictsAreRecordedForHistoryReplay() {
        var perm = new CompletableFuture<PermissionReply>();
        var ask = new CompletableFuture<Map<String, String>>();
        String p = registry.registerPermission("Bash", "rm -rf", perm);
        String a = registry.registerQuestion(List.of(), ask);

        registry.settlePermission(p, PermissionReply.of(PermissionResponse.DENY));
        registry.settleQuestion(a, Map.of());

        assertEquals(Map.of(p, "deny"), registry.settledPermissionVerdicts());
        assertEquals(Map.of(a, "answered"), registry.settledQuestionIds());
    }

    @Test
    void cancelAllPendingDeniesAndUnblocksEverything() throws Exception {
        var perm = new CompletableFuture<PermissionReply>();
        var ask = new CompletableFuture<Map<String, String>>();
        registry.registerPermission("Bash", "rm -rf", perm);
        registry.registerQuestion(List.of(new AskUserDialog.Question("go?", "确认", List.of(), false)), ask);

        assertEquals(2, registry.cancelAllPending());

        assertEquals(PermissionResponse.DENY, perm.get(1, TimeUnit.SECONDS).response());
        assertEquals(Map.of(), ask.get(1, TimeUnit.SECONDS));
        assertEquals(0, registry.pendingCount());
    }
}