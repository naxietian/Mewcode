/**
 * seq 游标：连续才接受，重复丢弃，跳号报缺口（缺口由调用方触发重连补发）。
 * 不缓存帧、不猜测丢失内容——缺了就让服务端从 lastEventId+1 重发。
 */
export type SeqResult = 'accept' | 'duplicate' | 'gap';

export class SeqTracker {
  private contig: number;

  constructor(baseline = 0) {
    this.contig = baseline;
  }

  accept(seq: number): SeqResult {
    if (seq <= this.contig) return 'duplicate';
    if (seq === this.contig + 1) {
      this.contig = seq;
      return 'accept';
    }
    return 'gap';
  }

  /** 已连续收到的最大 seq；从未收到过则为 null（表示应全量重放）。 */
  get lastEventId(): number | null {
    return this.contig > 0 ? this.contig : null;
  }

  /** 从服务端历史（{@code GET /sessions/{id}/messages}）恢复游标。 */
  seed(lastId: number): void {
    this.contig = Math.max(0, lastId);
  }

  reset(): void {
    this.contig = 0;
  }
}