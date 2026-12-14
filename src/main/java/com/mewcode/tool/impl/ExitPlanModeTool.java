// 来源：公众号@小林coding
// 后端八股网站：xiaolincoding.com
// Agent网站：xiaolinnote.com
// 简历模版：jianli.xiaolinnote.com

package com.mewcode.tool.impl;

import com.mewcode.tool.Tool;
import com.mewcode.tool.ToolCategory;
import com.mewcode.tool.ToolResult;

import java.util.Map;
import java.util.function.BooleanSupplier;

public class ExitPlanModeTool implements Tool {

    private static final String DESCRIPTION =
            "Exit plan mode and present the plan for user approval. "
                    + "Call this when your plan is complete and written to the plan file.";

    private BooleanSupplier isPlanMode;
    private BooleanSupplier planExists;
    private Runnable onExit;

    public void setIsPlanMode(BooleanSupplier isPlanMode) {
        this.isPlanMode = isPlanMode;
    }

    public void setPlanExists(BooleanSupplier planExists) {
        this.planExists = planExists;
    }

    /** 真正切换到普通模式的回调：远程模式下由 RemoteServer 改权限模式并广播状态。 */
    public void setOnExit(Runnable onExit) {
        this.onExit = onExit;
    }

    @Override
    public String name() {
        return "ExitPlanMode";
    }

    @Override
    public String description() {
        return DESCRIPTION;
    }

    @Override
    public ToolCategory category() {
        return ToolCategory.READ;
    }

    @Override
    public Map<String, Object> schema() {
        return Map.of(
                "name", name(),
                "description", description(),
                "input_schema", Map.of(
                        "type", "object",
                        "properties", Map.of()
                )
        );
    }

    @Override
    public ToolResult execute(Map<String, Object> args) {
        if (isPlanMode != null && !isPlanMode.getAsBoolean()) {
            return new ToolResult(
                    "You are not in plan mode. This tool is only for exiting plan mode after writing a plan.",
                    true);
        }
        if (planExists != null && !planExists.getAsBoolean()) {
            return new ToolResult(
                    "No plan file found. Write the plan with WriteFile to the plan path shown in "
                            + "the plan-mode reminder (under .mewcode/plans/) — that write does not "
                            + "need approval — then call ExitPlanMode again.",
                    true);
        }
        if (onExit != null) {
            onExit.run();
        }
        return new ToolResult(
                "Plan mode will be exited after this turn. "
                        + "The user will be shown the plan approval dialog. "
                        + "Do not call any more tools — end your turn now.",
                false);
    }
}
