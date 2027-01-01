// A private Cloudflare R2 bucket, through its S3-compatible API.
// Secrets: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.
import { AwsClient } from 'npm:aws4fetch@1.0.20';
import { HttpError } from './gemini.ts';

export function r2() {
  const [account, accessKeyId, secretAccessKey, bucket] = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET']
    .map((name) => Deno.env.get(name)?.trim());
  if (!account || !accessKeyId || !secretAccessKey || !bucket) throw new HttpError(503, 'File storage is not set up yet');
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto', retries: 2 });
  const url = (key: string) => new URL(`https://${account}.r2.cloudflarestorage.com/${bucket}/${key}`);

  return {
    /** A link that does one thing to one object for `seconds`. Any headers given must be sent as given. */
    async link(method: 'GET' | 'PUT', key: string, seconds: number, headers: Record<string, string> = {}, query: Record<string, string> = {}) {
      const target = url(key);
      for (const [k, v] of Object.entries({ ...query, 'X-Amz-Expires': String(seconds) })) target.searchParams.set(k, v);
      const signed = await client.sign(target.toString(), { method, headers, aws: { signQuery: true, allHeaders: true } });
      return signed.url;
    },
    /** The object's size and first bytes, or null if there is no such object. */
    async peek(key: string) {
      const res = await client.fetch(url(key).toString(), { headers: { Range: 'bytes=0-11' } });
      if (res.status === 404) return null;
      if (!res.ok) throw new HttpError(502, 'File storage did not answer');
      const total = res.headers.get('Content-Range')?.split('/')[1];
      const start = new Uint8Array(await res.arrayBuffer());
      return { size: Number(total ?? res.headers.get('Content-Length')), start };
    },
    async remove(key: string) {
      const res = await client.fetch(url(key).toString(), { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw new HttpError(502, 'File storage could not delete the file');
    },
  };
}
