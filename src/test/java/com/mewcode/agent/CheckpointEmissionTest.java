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

    @Test
    void lastUserTextSkipsToolResultPlaceholder() {
        // addToolResultsMessage 把工具结果存成 role=user、content="" 的占位消息，
        // 反扫时不能把它当成用户说的话。
        var history = List.of(
                new Message("user", "修一下回滚"),
                new Message("assistant", "好的"),
                new Message("user", ""));
        assertEquals("修一下回滚", Agent.lastUserText(history));
    }

    @Test
    void lastUserTextSkipsOutputLimitRecoveryText() {
        // 撞输出上限时主循环会拼一条合成用户消息让模型续写，它也不是用户输入。
        var history = List.of(
                new Message("user", "继续"),
                new Message("assistant", "接着写"),
                new Message("user", "Output token limit hit. Resume directly from where you stopped. "
                        + "Do not apologize or repeat previous content. Pick up mid-thought if needed."));
        assertEquals("继续", Agent.lastUserText(history));
    }

    @Test
    void lastUserTextFallsBackWhenOnlySyntheticMessages() {
        var history = List.of(
                new Message("user", "<system-reminder>\nnote\n</system-reminder>"),
                new Message("user", ""),
                new Message("user", "   "),
                new Message("user", "Output token limit hit. Resume directly from where you stopped. "
                        + "Break remaining work into smaller pieces."));
        assertEquals("（无用户消息）", Agent.lastUserText(history));
    }

    @Test
    void lastUserTextFallsBackOnEmptyHistory() {
        assertEquals("（无用户消息）", Agent.lastUserText(List.of()));
        assertEquals("（无用户消息）", Agent.lastUserText(null));
    }
}
