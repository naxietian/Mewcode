package com.mewcode.agent;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.mewcode.conversation.Message;
import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * 回合检查点的入口逻辑：用户文本抽取口径（真正的发射时机由主循环驱动，
 * 事件映射由 {@code NewEventMappingTest} 覆盖）。
 */
class CheckpointEmissionTest {

    @Test
    void lastUserTextSkipsSystemReminders() {
        var history = List.of(
                new Message("user", "实现回滚"),
                new Message("assistant", "好的"),
                new Message("user", "<system-reminder>\nnote\n</system-reminder>"));
        assertEquals("实现回滚", Agent.lastUserText(history));
    }

    @Test
    void lastUserTextTruncatesTo200Chars() {
        String longText = "x".repeat(500);
        assertEquals(200, Agent.lastUserText(List.of(new Message("user", longText))).length());
    }
}
