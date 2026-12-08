// 바뀐 횟수를 세는 Map — 볼트 색인이 저장할 것이 있는지 판단하는 데 쓴다

/**
 * 항목을 넣거나 지울 때마다 수를 세는 Map.
 * 색인을 저장할지 판단한다 — 바뀐 것이 없으면 수십 MB 파일을 다시 쓰지 않는다.
 */
export class ChangeCountingMap<K, V> extends Map<K, V> {
  changes = 0;

  override set(key: K, value: V): this {
    this.changes++;
    return super.set(key, value);
  }

  override delete(key: K): boolean {
    const deleted = super.delete(key);
    if (deleted) this.changes++;
    return deleted;
  }

  override clear(): void {
    this.changes++;
    super.clear();
  }

  /** 항목 객체를 제자리에서 고쳤을 때 부른다. */
  markChanged(): void {
    this.changes++;
  }
}
