/**
 * Groups the keys a tenant is asked for in the same tick into one `read`, such
 * as those of the getters of a listed page. Every caller of the batch gets the
 * answer of that read, or its failure, and picks its own part. Nothing is kept
 * once the read starts: a later ask reads again.
 */
export function batchPerTick<Key, Answer>(
  read: (tenantId: string, keys: Key[]) => Promise<Answer>,
): (tenantId: string, key: Key) => Promise<Answer> {
  const open = new Map<string, { keys: Key[]; answer: Promise<Answer> }>();
  return (tenantId, key) => {
    const batch = open.get(tenantId);
    if (batch) {
      batch.keys.push(key);
      return batch.answer;
    }
    const keys = [key];
    const answer = Promise.resolve().then(() => {
      open.delete(tenantId);
      return read(tenantId, keys);
    });
    open.set(tenantId, { keys, answer });
    return answer;
  };
}
