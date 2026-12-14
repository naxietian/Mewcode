// 来源：公众号@小林coding
// 后端八股网站：xiaolincoding.com
// Agent网站：xiaolinnote.com
// 简历模版：jianli.xiaolinnote.com

package com.mewcode.tool.impl;

import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * ExitPlanMode 的两种结局：计划文件缺失时必须失败并让模型补齐（Agent 侧不再 break），
 * 计划文件存在才算真正退出（远程模式下由 onExit 把权限模式切回去）。
 */
class ExitPlanModeToolTest {

    @Test
    void missingPlanFileFailsAndKeepsPlanMode() {
        ExitPlanModeTool tool = new ExitPlanModeTool();
        AtomicInteger exits = new AtomicInteger();
        tool.setIsPlanMode(() -> true);
        tool.setPlanExists(() -> false);
        tool.setOnExit(exits::incrementAndGet);

        var result = tool.execute(Map.of());

        assertTrue(result.isError(), "计划文件缺失应返回错误结果");
        assertEquals(0, exits.get(), "没退出计划模式，不能触发 onExit");
        assertTrue(result.output().contains("WriteFile"),
                "错误提示要告诉模型用 WriteFile 写计划文件再重试：" + result.output());
    }

    @Test
    void existingPlanFileExitsPlanMode() {
        ExitPlanModeTool tool = new ExitPlanModeTool();
        AtomicInteger exits = new AtomicInteger();
        tool.setIsPlanMode(() -> true);
        tool.setPlanExists(() -> true);
        tool.setOnExit(exits::incrementAndGet);

        var result = tool.execute(Map.of());

        assertFalse(result.isError());
        assertEquals(1, exits.get(), "成功退出时应触发 onExit 恢复权限模式");
    }
}
