/**
 * Shared Upstash signature check for QStash callbacks.
 */

export async function verifyQStashSignature(params: {
  body: string;
  signature: string;
  url?: string | null;
}): Promise<boolean> {
  const currentSigningKey = process.env.QSTASH_CURRENT_SIGNING_KEY?.trim();
  const nextSigningKey = process.env.QSTASH_NEXT_SIGNING_KEY?.trim();
  if (!currentSigningKey || !nextSigningKey) return false;
  if (!params.signature.trim()) return false;

  try {
    const { Receiver } = await import('@upstash/qstash');
    const receiver = new Receiver({ currentSigningKey, nextSigningKey });
    await receiver.verify({
      signature: params.signature,
      body: params.body,
      url: params.url ?? undefined,
    });
    return true;
  } catch {
    return false;
  }
}
