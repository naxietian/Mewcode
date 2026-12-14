package com.mewcode.todo;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 会话内待办（三态：pending / in_progress / completed，优先级可选）。
 *
 * <p>模型每次调用 `TodoWrite` 传完整列表，这里做"整表替换 + id 保留"：
 * 带 id 的条目沿用原 id，没带 id 的新条目分配 `t{n}`；被删掉的条目直接消失；
 * 空列表等于清空。校验规则只有三条（content 非空、状态合法、id 不重复），
 * 因为 spec-m4 的 B1 只要求这三件——不额外发明"至少几项/最多一个进行中"这类
 * 契约里没有的硬规则，避免模型正常任务被工具误伤。
 */
public final class TodoStore {

    public static final Set<String> STATUSES = Set.of("pending", "in_progress", "completed");

    /** 一条待办；priority 可空（数字越小越优先）。 */
    public record Item(String id, String content, String status, Integer priority) {}

    private final List<Item> items = new ArrayList<>();
    private int nextId = 1;

    public synchronized List<Item> merge(List<Map<String, Object>> requested) {
        if (requested == null) throw new IllegalArgumentException("todos 必须是数组");
        List<Item> next = normalize(requested);
        items.clear();
        items.addAll(next);
        return List.copyOf(items);
    }

    public synchronized List<Item> items() {
        return List.copyOf(items);
    }

    /** 直接用已校验的条目覆盖（从会话落盘恢复时用；不再做整表校验）。 */
    public synchronized void replace(List<Item> restored) {
        items.clear();
        if (restored != null) items.addAll(restored);
        for (Item item : items) bumpNextId(item.id());
    }

    public synchronized void clear() {
        items.clear();
        nextId = 1;
    }

    private List<Item> normalize(List<Map<String, Object>> requested) {
        List<Item> normalized = new ArrayList<>();
        Set<String> ids = new LinkedHashSet<>();
        for (Map<String, Object> raw : requested) {
            if (raw == null) throw new IllegalArgumentException("待办项不能为空");
            String content = asText(raw.get("content"));
            if (content.isBlank()) throw new IllegalArgumentException("待办内容不能为空");
            String status = asText(raw.get("status"));
            if (!STATUSES.contains(status)) {
                throw new IllegalArgumentException("状态只能是 pending/in_progress/completed，收到：" + status);
            }
            String id = asText(raw.get("id"));
            if (id.isBlank()) {
                id = "t" + nextId++;
                // 生成的 id 也要登记：否则同一请求里"先自动生成 t1、后显式传 t1"会产出两条同 id
                ids.add(id);
            } else if (!ids.add(id)) {
                throw new IllegalArgumentException("待办 id 重复：" + id);
            }
            bumpNextId(id);
            normalized.add(new Item(id, content.strip(), status, asPriority(raw.get("priority"))));
        }
        return normalized;
    }

    private void bumpNextId(String id) {
        if (!id.startsWith("t") || id.length() == 1) return;
        try {
            nextId = Math.max(nextId, Integer.parseInt(id.substring(1)) + 1);
        } catch (NumberFormatException ignored) {
            // 非数字后缀的 id 原样保留
        }
    }

    private static Integer asPriority(Object value) {
        if (value == null || String.valueOf(value).isBlank()) return null;
        if (value instanceof Number number) return number.intValue();
        try {
            return Integer.parseInt(String.valueOf(value).strip());
        } catch (NumberFormatException error) {
            throw new IllegalArgumentException("priority 必须是数字");
        }
    }

    private static String asText(Object value) {
        return value == null ? "" : String.valueOf(value).strip();
    }
}
