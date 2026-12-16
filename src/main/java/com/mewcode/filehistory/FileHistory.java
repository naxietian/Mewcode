package com.mewcode.filehistory;

import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.*;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;

public class FileHistory {

    /** 备份记录：backupName 是相对 sessionDir 的文件名（如 3f2a...@v1），version 是版本号。 */
    public record Backup(String backupName, int version) {}

    /** 快照（内存 API）：稳定 id、消息索引、记录数、用户文本、备份映射、时间戳。 */
    public record Snapshot(
            long id,
            int messageIndex,
            int recordCount,
            String userText,
            Map<String, Backup> backups,
            Instant timestamp
    ) {}

    /**
     * 磁盘序列化行：与 Snapshot 一一对应，但 ts 用 epoch-millis long 表示，
     * 避免依赖 jackson-datatype-jsr310。仅用于 JSONL 读写，不暴露给外部。
     */
    private record SnapshotRow(
            long id,
            int messageIndex,
            int recordCount,
            String userText,
            Map<String, Backup> backups,
            long ts
    ) {
        static SnapshotRow fromSnapshot(Snapshot s) {
            return new SnapshotRow(
                    s.id(), s.messageIndex(), s.recordCount(), s.userText(),
                    s.backups(), s.timestamp().toEpochMilli());
        }

        Snapshot toSnapshot() {
            return new Snapshot(id, messageIndex, recordCount, userText, backups, Instant.ofEpochMilli(ts));
        }
    }

    private static final int MAX_SNAPSHOTS = 100;
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private final Path sessionDir;
    private final Path snapshotsFile;
    private final boolean persistenceEnabled;
    private final Map<String, Integer> trackedFiles = new LinkedHashMap<>();
    private final List<Snapshot> snapshots = new CopyOnWriteArrayList<>();
    private long nextId;

    public FileHistory(String baseDir, String sessionId) {
        // baseDir/sessionId 为空时禁用持久化（测试、一次性调用场景）
        if (baseDir == null || baseDir.isBlank() || sessionId == null || sessionId.isBlank()) {
            this.sessionDir = null;
            this.snapshotsFile = null;
            this.persistenceEnabled = false;
            this.nextId = 0;
            return;
        }
        this.sessionDir = Path.of(baseDir, ".mewcode", "file-history", sessionId);
        this.snapshotsFile = sessionDir.resolve("snapshots.jsonl");
        this.persistenceEnabled = true;
        try {
            Files.createDirectories(sessionDir);
        } catch (IOException ignored) {}

        // 从磁盘加载已有快照，恢复 nextId 和 trackedFiles
        loadSnapshots();
    }

    /** 从 snapshots.jsonl 逐行加载快照（通过 SnapshotRow 中转），坏行跳过；用最新快照的 backups 重建 trackedFiles。 */
    private void loadSnapshots() {
        if (!persistenceEnabled || !Files.exists(snapshotsFile)) {
            nextId = 0;
            return;
        }
        long maxId = -1;
        Snapshot latest = null;
        try (var lines = Files.lines(snapshotsFile)) {
            for (String line : lines.toList()) {
                if (line.isBlank()) continue;
                try {
                    SnapshotRow row = MAPPER.readValue(line, SnapshotRow.class);
                    Snapshot s = row.toSnapshot();
                    snapshots.add(s);
                    if (s.id() > maxId) {
                        maxId = s.id();
                        latest = s;
                    }
                } catch (Exception ignored) {
                    // 坏行跳过，不影响其他快照
                }
            }
        } catch (IOException ignored) {
            // 读取失败则当作无历史
        }
        nextId = maxId + 1;

        // 用最新快照的 backups 重建 trackedFiles，避免重启后版本从 @v1 重来覆盖旧备份
        if (latest != null) {
            for (var entry : latest.backups().entrySet()) {
                trackedFiles.put(entry.getKey(), entry.getValue().version());
            }
        }
    }

    private String backupName(String filePath, int version) {
        return hashPrefix(filePath) + "@v" + version;
    }

    /**
     * 快照备份名：独立命名空间 {@code hash@s{snapshotId}}。
     *
     * <p>不能用 {@code @v{ver}}：那是 trackEdit 记录「本次编辑之前内容」的槽位，会被下一次
     * 编辑覆盖，导致回滚到快照时拿到编辑前/编辑后的错误内容（见 D3 回归）。也不复用同一个
     * 名字多次写快照，避免未走 trackEdit 的改动（如 Bash 改文件）互相覆盖。
     */
    private String snapshotBackupName(String filePath, long snapshotId) {
        return hashPrefix(filePath) + "@s" + snapshotId;
    }

    private String hashPrefix(String filePath) {
        try {
            var md = MessageDigest.getInstance("SHA-256");
            byte[] hash = md.digest(filePath.getBytes());
            return "%02x%02x%02x%02x%02x%02x%02x%02x".formatted(
                    hash[0], hash[1], hash[2], hash[3],
                    hash[4], hash[5], hash[6], hash[7]);
        } catch (Exception e) {
            return "backup-" + filePath.hashCode();
        }
    }

    public synchronized void trackEdit(String path) {
        Path absPath;
        try {
            absPath = Path.of(path).toAbsolutePath();
        } catch (Exception e) {
            absPath = Path.of(path);
        }
        String key = absPath.toString();

        int ver = trackedFiles.getOrDefault(key, 0);
        int newVer = ver + 1;

        if (persistenceEnabled) {
            try {
                byte[] data = Files.readAllBytes(absPath);
                Path bp = sessionDir.resolve(backupName(key, newVer));
                Files.write(bp, data);
            } catch (IOException ignored) {
                // 文件尚不存在（新建文件）—— 不备份，但仍追踪
            }
        }

        trackedFiles.put(key, newVer);
    }

    /**
     * 创建快照并持久化。返回新创建的快照（含稳定 id）。
     *
     * @param messageIndex 当前消息在对话中的索引
     * @param recordCount  当前会话记录总数
     * @param userText     触发此快照的用户消息文本
     */
    public synchronized Snapshot makeSnapshot(int messageIndex, int recordCount, String userText) {
        long snapshotId = nextId;
        var backups = new LinkedHashMap<String, Backup>();
        for (var entry : trackedFiles.entrySet()) {
            String path = entry.getKey();
            int ver = entry.getValue();
            String bpName = snapshotBackupName(path, snapshotId);

            if (persistenceEnabled) {
                Path bp = sessionDir.resolve(bpName);
                // 快照语义 = 「此刻该文件的内容」：总是写当前内容，保证回滚到本快照时拿到的是
                // 快照时刻的状态（而不是上一次编辑之前的内容）。文件此刻不存在则不写备份，
                // 回滚时读到缺失备份即按「删除」处理。
                try {
                    byte[] data = Files.readAllBytes(Path.of(path));
                    Files.write(bp, data);
                } catch (IOException ignored) {}
            }

            backups.put(path, new Backup(bpName, ver));
        }

        Snapshot snap = new Snapshot(snapshotId, messageIndex, recordCount, userText, backups, Instant.now());
        nextId = snapshotId + 1;
        snapshots.add(snap);

        while (snapshots.size() > MAX_SNAPSHOTS) {
            snapshots.removeFirst();
        }

        persist();
        return snap;
    }

    /** 兼容旧接口：TUI 使用 makeSnapshot(msgIndex, userText)，recordCount 默认 0。 */
    public synchronized void makeSnapshot(int msgIndex, String userText) {
        makeSnapshot(msgIndex, 0, userText);
    }

    /** 按稳定 id 查找快照，不存在返回 null。 */
    public Snapshot findSnapshot(long id) {
        for (Snapshot s : snapshots) {
            if (s.id() == id) return s;
        }
        return null;
    }

    /** 按稳定 id 回滚文件到指定快照状态。不存在返回空列表。 */
    public synchronized List<String> rewind(long id) {
        int index = -1;
        for (int i = 0; i < snapshots.size(); i++) {
            if (snapshots.get(i).id() == id) {
                index = i;
                break;
            }
        }
        if (index < 0) return List.of();
        return rewind(index);
    }

    /** 丢弃 id 之后（不含）的所有快照，内存和文件同步更新。 */
    public synchronized void discardAfter(long id) {
        snapshots.removeIf(s -> s.id() > id);
        // 防止不存在的 id 将 nextId 降到已有快照 id 之下，导致后续 id 复用
        long maxRemaining = -1;
        for (Snapshot s : snapshots) {
            if (s.id() > maxRemaining) maxRemaining = s.id();
        }
        nextId = Math.max(id + 1, maxRemaining + 1);
        persist();
    }

    /** 当前快照数量。 */
    public int size() {
        return snapshots.size();
    }

    public List<Snapshot> getSnapshots() {
        return List.copyOf(snapshots);
    }

    public boolean hasSnapshots() {
        return !snapshots.isEmpty();
    }

    /** 按位置回滚（TUI 用），内部委托给对应快照的稳定 id。 */
    public synchronized List<String> rewind(int snapshotIndex) {
        // 持久化未启用时不做任何文件操作，安全空返回
        if (!persistenceEnabled) return List.of();
        if (snapshotIndex < 0 || snapshotIndex >= snapshots.size()) {
            return List.of();
        }

        Snapshot target = snapshots.get(snapshotIndex);
        var changed = new ArrayList<String>();

        for (var entry : target.backups().entrySet()) {
            String filePath = entry.getKey();
            Backup backup = entry.getValue();

            try {
                // 通过 sessionDir + backupName 定位备份文件
                byte[] backupData = Files.readAllBytes(sessionDir.resolve(backup.backupName()));
                byte[] currentData = new byte[0];
                try {
                    currentData = Files.readAllBytes(Path.of(filePath));
                } catch (IOException ignored) {}

                if (!Arrays.equals(currentData, backupData)) {
                    Files.createDirectories(Path.of(filePath).getParent());
                    Files.write(Path.of(filePath), backupData);
                    changed.add(filePath);
                }
            } catch (IOException e) {
                // 备份缺失 → 该时间点文件不存在
                try {
                    if (Files.exists(Path.of(filePath))) {
                        Files.delete(Path.of(filePath));
                        changed.add(filePath);
                    }
                } catch (IOException ignored) {}
            }
        }

        // target 之后才第一次被追踪的文件，target.backups() 里没有它们的记录，
        // 上面这段循环碰不到：在 target 那个时间点它们还不存在，回滚到那个点
        // 就该删掉，不能留在磁盘上。
        var createdAfterTarget = new ArrayList<>(trackedFiles.keySet());
        createdAfterTarget.removeAll(target.backups().keySet());
        for (String filePath : createdAfterTarget) {
            try {
                if (Files.exists(Path.of(filePath))) {
                    Files.delete(Path.of(filePath));
                    changed.add(filePath);
                }
            } catch (IOException ignored) {}
            trackedFiles.remove(filePath);
        }

        // 截断目标之后的快照
        while (snapshots.size() > snapshotIndex + 1) {
            snapshots.removeLast();
        }

        // 重置追踪版本
        for (var entry : target.backups().entrySet()) {
            trackedFiles.put(entry.getKey(), entry.getValue().version());
        }

        persist();
        return changed;
    }

    /**
     * 将当前快照列表原子写入 snapshots.jsonl（通过 SnapshotRow 中转），异常静默（best-effort）。
     * Jackson 映射错误由构造保证不可能发生（SnapshotRow 只含基本类型 + Map<String,Backup>）。
     */
    private void persist() {
        if (!persistenceEnabled) return;
        try {
            Path tmp = snapshotsFile.resolveSibling("snapshots.jsonl.tmp");
            var sb = new StringBuilder();
            for (Snapshot s : snapshots) {
                sb.append(MAPPER.writeValueAsString(SnapshotRow.fromSnapshot(s))).append('\n');
            }
            Files.writeString(tmp, sb.toString());
            Files.move(tmp, snapshotsFile, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } catch (Exception ignored) {
            // best-effort：IO 失败不影响内存中的快照功能；
            // Jackson 映射错误由 SnapshotRow 的类型保证不可能发生
        }
    }
}
