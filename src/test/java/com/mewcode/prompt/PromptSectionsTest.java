package com.mewcode.prompt;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

/**
 * 待办面板只认 TodoWrite：系统提示必须引导模型用它，而不是任务板那套 TaskCreate。
 */
class PromptSectionsTest {

    private static String buildPrompt() {
        var env = new PromptBuilder.EnvironmentContext(
                "D:/work", "windows 11", "amd64", "bash", false, "", "test-model", "2026-12-13");
        return PromptBuilder.buildSystemPrompt(env, new PromptBuilder.BuildOptions());
    }

    @Test
    void planningSectionDescribesTodoWriteLifecycle() {
        String content = PromptSections.planningSection().content();
        assertTrue(content.contains("TodoWrite"));
        assertTrue(content.contains("in_progress"));
        assertTrue(content.contains("completed"));
    }

    @Test
    void systemPromptPlacesPlanningBeforeToolGuidanceAndDropsTaskCreatePlanning() {
        String prompt = buildPrompt();
        int actions = prompt.indexOf("# Executing actions with care");
        int planning = prompt.indexOf("# Planning with todos");
        int tools = prompt.indexOf("# Using your tools");

        assertTrue(actions >= 0 && planning >= 0 && tools >= 0, "三段都应出现在系统提示里");
        assertTrue(actions < planning && planning < tools, "Planning 段应排在动作与工具指引之间");
        assertTrue(prompt.contains("Use TodoWrite to plan and track work"));
        assertFalse(prompt.contains("Use TaskCreate to plan and track work"), "任务板不是待办面板的数据源");
    }
}
