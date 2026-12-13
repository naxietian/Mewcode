package com.mewcode.tool.impl;

import com.mewcode.todo.TodoStore;
import com.mewcode.tool.Tool;
import com.mewcode.tool.ToolCategory;
import com.mewcode.tool.ToolResult;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * 待办工具：模型用它维护"当前正在做什么"的清单，前端据此显示待办面板。
 *
 * <p>每次传完整列表（整表替换），不是增量补丁；校验失败返回 isError（模型能看到并改正），
 * store 保持上一次合法状态不变。校验规则只来自 spec-m4 B1：content 非空、状态三态合法、
 * 可选优先级。不额外发明"至少几项/最多一个进行中"这类契约里没有的硬规则。
 */
public final class TodoWriteTool implements Tool {

    private final TodoStore store;
    private final Consumer<List<TodoStore.Item>> onChange;

    public TodoWriteTool(TodoStore store, Consumer<List<TodoStore.Item>> onChange) {
        this.store = store;
        this.onChange = onChange == null ? items -> {} : onChange;
    }

    @Override
    public String name() {
        return "TodoWrite";
    }

    @Override
    public String description() {
        return """
                维护当前会话的待办清单（整表替换）。规则：
                - 每次传完整的 todos 列表，不要只传增量；
                - status 只能是 pending / in_progress / completed；
                - 更新已有条目的状态时带上原 id（首次创建可省略 id）；
                - priority 可选，数字越小越优先；
                - 任务完成后把状态改成 completed，不要删除仍有价值的条目。""";
    }

    @Override
    public ToolCategory category() {
        return ToolCategory.READ;
    }

    @Override
    public Map<String, Object> schema() {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("type", "object");
        item.put("properties", Map.of(
                "id", Map.of("type", "string", "description", "已有条目的 id；新建条目可省略"),
                "content", Map.of("type", "string", "description", "待办内容"),
                "status", Map.of("type", "string", "enum", List.of("pending", "in_progress", "completed")),
                "priority", Map.of("type", "integer", "description", "可选，数字越小越优先")));
        item.put("required", List.of("content", "status"));

        // 内建工具的 schema() 一律返回 {name, description, input_schema} 外壳：
        // ToolRegistry.getAllSchemas 直接取 base.get("name")，缺键会让 Map.of 抛 NPE，
        // 整个 agent 循环起不来（表现为"发送没反应"）。
        return Map.of(
                "name", name(),
                "description", description(),
                "input_schema", Map.of(
                        "type", "object",
                        "properties", Map.of("todos", Map.of("type", "array", "items", item)),
                        "required", List.of("todos")));
    }

    @Override
    public ToolResult execute(Map<String, Object> args) {
        Object raw = args == null ? null : args.get("todos");
        if (!(raw instanceof List<?> list)) {
            return ToolResult.error("todos 必须是数组");
        }
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> requested = (List<Map<String, Object>>) list;
        try {
            List<TodoStore.Item> items = store.merge(requested);
            onChange.accept(items);
            long done = items.stream().filter(item -> "completed".equals(item.status())).count();
            return ToolResult.success("待办已更新：" + items.size() + " 项（已完成 " + done + " 项）");
        } catch (IllegalArgumentException error) {
            return ToolResult.error(error.getMessage());
        }
    }
}
