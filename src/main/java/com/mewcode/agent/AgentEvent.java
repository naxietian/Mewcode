// 来源：公众号@小林coding
// 后端八股网站：xiaolincoding.com
// Agent网站：xiaolinnote.com
// 简历模版：jianli.xiaolinnote.com

package com.mewcode.agent;

import com.mewcode.permission.PermissionReply;

import java.util.Map;
import java.util.concurrent.CompletableFuture;

public sealed interface AgentEvent {

    record StreamText(String text) implements AgentEvent {}

    record ThinkingText(String text) implements AgentEvent {}

    record ThinkingComplete(String thinking, String signature) implements AgentEvent {}

    record ToolUseEvent(String toolId, String toolName, Map<String, Object> args) implements AgentEvent {}

    record ToolResultEvent(String toolId, String toolName, String output,
                           boolean isError, double elapsed) implements AgentEvent {}

    record TurnComplete(int turn) implements AgentEvent {}

    record LoopComplete(int totalTurns) implements AgentEvent {}

    record UsageEvent(int inputTokens, int outputTokens) implements AgentEvent {}

    record ErrorEvent(String message) implements AgentEvent {}

    record CompactEvent(String message) implements AgentEvent {}

    record RetryEvent(String reason, long waitMs) implements AgentEvent {}

    record PermissionRequestEvent(String toolName, String description,
                                  CompletableFuture<PermissionReply> future) implements AgentEvent {}

    record AskUserRequestEvent(
            java.util.List<com.mewcode.tui.dialog.AskUserDialog.Question> questions,
            CompletableFuture<Map<String, String>> future) implements AgentEvent {}

    /** 工具执行中的增量输出（阶段 0 新增，契约 type=工具输出增量）。 */
    record ToolOutputChunkEvent(String toolId, String chunk, String stream) implements AgentEvent {}

    /** 结构化文件变更（阶段 0 新增，契约 type=file_change）。 */
    record FileChangeEvent(String path, String kind, String before, String after, String toolId)
            implements AgentEvent {}

    /** 待办整表更新（阶段 4 新增，契约 type=todo_update，spec-m4 B2）。 */
    record TodoUpdateEvent(java.util.List<com.mewcode.todo.TodoStore.Item> items) implements AgentEvent {}
}
