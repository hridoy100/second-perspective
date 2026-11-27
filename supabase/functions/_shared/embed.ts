import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// gte-small runs inside the Supabase Edge Runtime: free, no external API, 384-dim vectors.
const session = new Supabase.ai.Session("gte-small");

export async function embed(text: string): Promise<number[]> {
  const out = await session.run(text, { mean_pool: true, normalize: true });
  return out as number[];
}
