package com.mewcode.agent;

import com.mewcode.permission.PermissionReply;

import java.util.List;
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

    /**
     * 上下文压缩完成（阶段 5 扩展）：{@code message} 为原有的人类可读摘要行，
     * 其余字段供 Web 端压缩分隔条展示——摘要字数、原样保留的消息条数，以及
     * 压缩前后的 token 估算值。旧的三方构造点用单参构造器即可，指标为 0。
     */
    record CompactEvent(String message, int summaryChars, int keepCount,
                        int beforeTokens, int afterTokens) implements AgentEvent {
        public CompactEvent(String message) {
            this(message, 0, 0, 0, 0);
        }
    }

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

    /** 回合检查点（阶段 5 新增，契约 type=checkpoint）：文件快照 + 可回滚的会话记录位置。 */
    record CheckpointEvent(long id, int recordCount, String userText, long ts, List<String> files)
            implements AgentEvent {}
}
