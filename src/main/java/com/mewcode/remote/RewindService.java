package com.mewcode.remote;

import com.mewcode.conversation.ConversationManager;
import com.mewcode.filehistory.FileHistory;
import com.mewcode.session.SessionManager;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Optional;

/**
 * 回滚执行器：把时间线上的一个检查点翻译成「文件回退 + 会话记录截断 + 对话重建」。
 *
 * <p>一次回滚最多做三件事（按模式裁剪）：
 * <ul>
 *   <li>代码：把检查点备份过的文件恢复到当时的内容（{@link FileHistory#rewind(long)}），
 *       并丢弃检查点之后的文件快照；</li>
 *   <li>对话：把 {@code <sid>.jsonl} 截断到检查点记录数，再按截断后的记录重建内存对话；</li>
 *   <li>无论哪种模式都会丢弃检查点之后的文件快照（{@link FileHistory#discardAfter(long)}），
 *       否则「未来」的快照会继续出现在时间线上。</li>
 * </ul>
 */
public class RewindService {

    /** 回滚模式；wire 值是前后端约定的字符串。 */
    public enum RewindMode {
        CODE_AND_CONVERSATION("code_and_conversation"),
        CONVERSATION_ONLY("conversation_only"),
        CODE_ONLY("code_only");

        private final String wire;

        RewindMode(String wire) {
            this.wire = wire;
        }

        /** 协议里的模式名。 */
        public String wire() {
            return wire;
        }

        /** 解析协议值；未知值抛 {@link IllegalArgumentException}。 */
        public static RewindMode fromWire(String value) {
            for (RewindMode mode : values()) {
                if (mode.wire.equals(value)) {
                    return mode;
                }
            }
            throw new IllegalArgumentException("unknown rewind mode: " + value);
        }
    }

    /** 预览里的单个文件状态：modified | deleted | created。 */
    public record FilePreview(String path, String status) {}

    /** 检查点预览：用户文本、会话记录数、会受影响的文件列表（未变化的文件不列出）。 */
    public record CheckpointPreview(String userText, int recordCount, List<FilePreview> files) {}

    /** 回滚结果：变更文件、保留的记录数、模式、告警（暂为空）和回滚后的对话。 */
    public record RewindResult(
            List<String> changedFiles,
            int truncatedRecords,
            RewindMode mode,
            List<String> warnings,
            ConversationManager conversation
    ) {}

    private final String workDir;
    private final String sessionId;
    private final ConversationManager conversation;
    private final FileHistory fileHistory;

    public RewindService(String workDir, String sessionId, ConversationManager conv, FileHistory fh) {
        this.workDir = workDir;
        this.sessionId = sessionId;
        this.conversation = conv != null ? conv : new ConversationManager();
        this.fileHistory = fh;
    }

    /** 当前会话的全部检查点（文件历史快照），按创建顺序。 */
    public List<FileHistory.Snapshot> checkpoints() {
        return fileHistory.getSnapshots();
    }

    /**
     * 预览回滚到某个检查点会改动的文件。
     *
     * <p>只列出状态有变化的文件：当前文件缺失 → {@code deleted}；内容与备份一致 → 跳过；
     * 否则 {@code modified}；备份缺失但当前文件存在 → {@code created}。
     * 快照不存在（已过期/被丢弃）返回 {@link Optional#empty()}。
     */
    public Optional<CheckpointPreview> preview(long id) {
        FileHistory.Snapshot snapshot = fileHistory.findSnapshot(id);
        if (snapshot == null) {
            return Optional.empty();
        }
        Path backupDir = backupsDir();
        List<FilePreview> files = new ArrayList<>();
        for (var entry : snapshot.backups().entrySet()) {
            Path current = Path.of(entry.getKey());
            Path backup = backupDir.resolve(entry.getValue().backupName());
            String status;
            if (!Files.exists(current)) {
                // 快照之后被删掉的文件：回滚会把它恢复回来（前端显示为 deleted → 可恢复）
                status = "deleted";
            } else if (!Files.exists(backup)) {
                status = "created";
            } else if (sameContent(current, backup)) {
                continue;
            } else {
                status = "modified";
            }
            files.add(new FilePreview(entry.getKey(), status));
        }
        String userText = snapshot.userText() == null ? "" : snapshot.userText();
        return Optional.of(new CheckpointPreview(userText, snapshot.recordCount(), List.copyOf(files)));
    }

    /**
     * 回滚到某个检查点。
     *
     * <p>执行顺序固定：先截断会话并重建对话（这样即使之后文件回滚失败，对话也停在检查点），
     * 再回滚文件；最后无论哪种模式都丢弃检查点之后快照。
     * 快照不存在抛 {@link NoSuchElementException}，消息为 {@code snapshot_expired}（REST 410 用）。
     */
    public RewindResult rewind(long id, RewindMode mode) {
        FileHistory.Snapshot snapshot = fileHistory.findSnapshot(id);
        if (snapshot == null) {
            throw new NoSuchElementException("snapshot_expired");
        }
        RewindMode effectiveMode = mode != null ? mode : RewindMode.CODE_AND_CONVERSATION;

        int truncatedRecords = 0;
        if (effectiveMode != RewindMode.CODE_ONLY) {
            truncatedRecords = SessionManager.truncateTo(workDir, sessionId, snapshot.recordCount());
            ConversationManager rebuilt = SessionManager.rebuildConversation(
                    SessionManager.loadSession(workDir, sessionId));
            // 原地替换历史：调用方（RemoteServer）继续持有同一个 ConversationManager 实例
            conversation.getMessagesMutable().clear();
            conversation.getMessagesMutable().addAll(rebuilt.getMessages());
            conversation.clearUsageAnchor();
            // system-reminder（指令/记忆/技能清单）不写 JSONL，重建后的历史里没有它；
            // 不清标记的话 Agent 之后每轮都会跳过重注入，项目指令与技能就此丢失直到下次压缩。
            conversation.resetLtmInjected();
        }

        List<String> changedFiles = List.of();
        if (effectiveMode != RewindMode.CONVERSATION_ONLY) {
            changedFiles = fileHistory.rewind(id);
        }
        // 即使只回滚代码也要丢掉「未来」的快照，时间线上不会再有比它新的检查点
        fileHistory.discardAfter(id);

        return new RewindResult(List.copyOf(changedFiles), truncatedRecords, effectiveMode, List.of(), conversation);
    }

    private Path backupsDir() {
        return Path.of(workDir, ".mewcode", "file-history", sessionId);
    }

    private static boolean sameContent(Path left, Path right) {
        try {
            if (Files.size(left) != Files.size(right)) {
                return false;
            }
            return Files.mismatch(left, right) == -1;
        } catch (IOException e) {
            return false;
        }
    }
}
