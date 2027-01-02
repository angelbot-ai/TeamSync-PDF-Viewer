/**
 * TeamSync Office Converter — Edge Serverless Function (Vercel)
 *
 * Implements the Hybrid Office Architecture:
 * 1. GET ?file=<url>: Lazy backend pre-conversion with global CDN edge caching.
 *    Subsequent requests are served instantly (<50ms) from Vercel Edge cache.
 * 2. POST: Multipart file upload streaming for ad-hoc / drag-and-drop conversions.
 * 3. Security: Injects Gotenberg Basic Auth server-side so credentials never leak to clients.
 * 4. Cross-Origin: Emits full CORS headers to allow secure access across any domain.
 */

export const config = {
  runtime: 'edge',
};

const RENDER_CONVERTER_URL =
  'https://teamsync-office-converter-1.onrender.com/forms/libreoffice/convert';

export const MAX_DOCUMENT_SIZE = 25 * 1024 * 1024; // 25 MB

export const ALLOWED_OFFICE_EXTENSIONS = new Set([
  'docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt', 'rtf', 'odt', 'ods', 'odp', 'csv'
]);

const ALLOWED_CONVERSION_FIELDS = new Set([
  'fitToPageWidth',
  'includeGridlines',
  'landscape',
  'nativePageRanges',
  'exportFormFields',
  'allowDuplicateFieldNames',
  'pdfa',
  'pdfua',
  'singlePageSheets',
  'skipEmptyPages',
  'merge',
]);

function isPrivateOrReservedIpv4(hostname: string): boolean {
  const parts = hostname.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return false;
  const [a, b, c] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT / shared address space
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918
  if (a === 192 && b === 168) return true; // RFC 1918
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF protocol / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return true; // Benchmark / TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast & reserved/broadcast
  return false;
}

/**
 * Validates that a requested file URL is safe to fetch and not attempting
 * Server-Side Request Forgery (SSRF) against internal, loopback, or metadata services.
 */
export function isSafeTargetUrl(
  rawUrl: string,
  reqOrigin: string
): { safe: true; url: URL } | { safe: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl, reqOrigin);
  } catch {
    return { safe: false, reason: 'Malformed URL' };
  }

  // Only allow HTTP/HTTPS
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { safe: false, reason: `Disallowed protocol: ${parsed.protocol}` };
  }

  // Port restrictions: reject internal service ports
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    return { safe: false, reason: `Disallowed port: ${parsed.port}` };
  }

  // Normalize trailing dots (FQDN root dot) so `localhost.` cannot bypass checks
  const rawHostname = parsed.hostname.toLowerCase().trim();
  const unbracketed = rawHostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const hostname = unbracketed;
  const isIpv6 = rawHostname.startsWith('[') || unbracketed.includes(':');

  if (!hostname) {
    return { safe: false, reason: 'Missing hostname' };
  }

  // Disallow loopback (IPv4 & IPv6)
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    unbracketed === '::1' ||
    unbracketed === '::' ||
    unbracketed === '0:0:0:0:0:0:0:1' ||
    unbracketed === '0:0:0:0:0:0:0:0'
  ) {
    return { safe: false, reason: 'Loopback addresses are forbidden' };
  }

  // Disallow cloud metadata endpoints & link-local
  if (
    hostname === '169.254.169.254' ||
    hostname.startsWith('169.254.') ||
    hostname === 'metadata.google.internal' ||
    hostname === 'instance-data'
  ) {
    return { safe: false, reason: 'Cloud metadata and link-local addresses are forbidden' };
  }

  // Disallow RFC 1918, CGNAT, and reserved IPv4 subnets
  if (isPrivateOrReservedIpv4(hostname)) {
    const firstOctet = parseInt(hostname.split('.')[0], 10);
    const secondOctet = parseInt(hostname.split('.')[1], 10);
    if (firstOctet === 100 && secondOctet >= 64 && secondOctet <= 127) {
      return { safe: false, reason: 'Shared address space (CGNAT/cloud metadata) is forbidden' };
    }
    return { safe: false, reason: 'Private IP subnets are forbidden' };
  }

  if (isIpv6) {
    // Disallow IPv6-mapped IPv4 (RFC 4291 ::ffff:0:0/96) and IPv4-compatible IPv6 (::0:0/96)
    if (
      unbracketed.startsWith('::ffff:') ||
      unbracketed.includes('::ffff') ||
      /^::([0-9a-f]{1,4}:)?[0-9a-f]{1,4}$/i.test(unbracketed) ||
      /^(0{1,4}:){4,5}ffff:/i.test(unbracketed)
    ) {
      return { safe: false, reason: 'IPv6-mapped and IPv4-compatible IPv6 addresses are forbidden' };
    }

    // Disallow IPv6 private / link-local / site-local / unique-local / multicast / NAT64
    if (
      /^fe[89ab][0-9a-f]?:/i.test(unbracketed) ||
      /^fec0:/i.test(unbracketed) ||
      /^f[cd][0-9a-f]{0,2}:/i.test(unbracketed) ||
      /^ff[0-9a-f]{0,2}:/i.test(unbracketed) ||
      unbracketed.startsWith('64:ff9b:') ||
      unbracketed.startsWith('100::')
    ) {
      return { safe: false, reason: 'Private/local IPv6 addresses are forbidden' };
    }
  }

  // Disallow DNS rebinding domain services
  if (
    hostname === 'nip.io' ||
    hostname.endsWith('.nip.io') ||
    hostname === 'sslip.io' ||
    hostname.endsWith('.sslip.io') ||
    hostname === 'localtest.me' ||
    hostname.endsWith('.localtest.me') ||
    hostname === 'lvh.me' ||
    hostname.endsWith('.lvh.me')
  ) {
    return { safe: false, reason: 'DNS rebinding domain services are forbidden' };
  }

  // Disallow internal domain suffixes
  if (
    hostname.endsWith('.internal') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.corp') ||
    hostname.endsWith('.lan') ||
    hostname.endsWith('.home.arpa')
  ) {
    return { safe: false, reason: 'Internal domain names are forbidden' };
  }

  // Enforce supported Office document extensions
  const path = parsed.pathname.toLowerCase();
  const lastDot = path.lastIndexOf('.');
  let ext = lastDot !== -1 ? path.slice(lastDot + 1) : null;
  if (!ext || !ALLOWED_OFFICE_EXTENSIONS.has(ext)) {
    for (const [, val] of parsed.searchParams.entries()) {
      const v = val.toLowerCase();
      const d = v.lastIndexOf('.');
      if (d !== -1 && ALLOWED_OFFICE_EXTENSIONS.has(v.slice(d + 1))) {
        ext = v.slice(d + 1);
        break;
      }
    }
  }

  if (!ext || !ALLOWED_OFFICE_EXTENSIONS.has(ext)) {
    return {
      safe: false,
      reason: `Target file must have a supported Office extension (.${Array.from(ALLOWED_OFFICE_EXTENSIONS).join(', .')})`,
    };
  }

  return { safe: true, url: parsed };
}

// Converter credentials come from the deployment environment (GOTENBERG_BASIC_AUTH)
// or optionally the Authorization header from the caller.

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
  'Access-Control-Max-Age': '86400',
};

export default async function handler(request: Request): Promise<Response> {
  // 1. Handle CORS preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: CORS_HEADERS,
    });
  }

  // Converter credentials from environment or client authorization header
  const basicAuth =
    ((globalThis as any).process?.env?.GOTENBERG_BASIC_AUTH as string | undefined) ||
    request.headers.get('Authorization') ||
    undefined;

  // Fail closed: without a converter credential this function must not forward anything.
  if (!basicAuth) {
    return new Response(
      JSON.stringify({ error: 'Converter not configured', message: 'GOTENBERG_BASIC_AUTH is not set' }),
      { status: 503, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
    );
  }

  // 2. GET: Lazy backend pre-conversion with CDN Edge Caching
  if (request.method === 'GET') {
    const reqUrl = new URL(request.url);
    const fileParam = reqUrl.searchParams.get('file') || reqUrl.searchParams.get('doc');

    if (!fileParam) {
      return new Response(
        JSON.stringify({
          error: 'Missing file parameter',
          message: 'Provide a document path or URL via ?file=<path_or_url>',
        }),
        {
          status: 400,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
        }
      );
    }

    try {
      // SEC-01: Validate target URL against SSRF and internal network scanning
      const validation = isSafeTargetUrl(fileParam, reqUrl.origin);
      if (!validation.safe) {
        return new Response(
          JSON.stringify({
            error: 'Forbidden target URL',
            message: `Target URL is not permitted: ${validation.reason}`,
          }),
          {
            status: 400,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
          }
        );
      }

      const targetUrl = validation.url.toString();

      // Fetch the source office document with manual redirect handling and timeout to prevent redirect SSRF & slowloris
      const fileResp = await fetch(targetUrl, {
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
      });
      if (fileResp.status >= 300 && fileResp.status < 400) {
        return new Response(
          JSON.stringify({
            error: 'Redirects not permitted',
            message: 'Target URL resulted in an HTTP redirect. Provide the direct document URL for security.',
          }),
          {
            status: 400,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
          }
        );
      }

      if (!fileResp.ok) {
        return new Response(
          JSON.stringify({
            error: 'Failed to fetch source document',
            status: fileResp.status,
            targetUrl,
          }),
          {
            status: 404,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
          }
        );
      }

      // SEC-02: Disallow dangerous content types (e.g. HTML, scripts, executables)
      const rawContentType = (fileResp.headers.get('content-type') || '').toLowerCase();
      if (
        rawContentType.includes('text/html') ||
        rawContentType.includes('text/javascript') ||
        rawContentType.includes('application/javascript') ||
        rawContentType.includes('application/x-msdownload') ||
        rawContentType.includes('application/x-sh') ||
        rawContentType.includes('application/x-executable')
      ) {
        return new Response(
          JSON.stringify({
            error: 'Invalid content type',
            message: `Upstream resource returned disallowed Content-Type: ${rawContentType}`,
          }),
          {
            status: 400,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
          }
        );
      }

      // SEC-02: Check content-length header before buffering
      const contentLengthHeader = fileResp.headers.get('content-length');
      if (contentLengthHeader) {
        const contentLength = parseInt(contentLengthHeader, 10);
        if (contentLength > MAX_DOCUMENT_SIZE) {
          return new Response(
            JSON.stringify({
              error: 'Payload Too Large',
              message: `Source document exceeds maximum allowed size of 25MB (${contentLength} bytes)`,
            }),
            {
              status: 413,
              headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
            }
          );
        }
      }

      const fileBuffer = await fileResp.arrayBuffer();
      if (fileBuffer.byteLength > MAX_DOCUMENT_SIZE) {
        return new Response(
          JSON.stringify({
            error: 'Payload Too Large',
            message: `Source document exceeds maximum allowed size of 25MB (${fileBuffer.byteLength} bytes)`,
          }),
          {
            status: 413,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
          }
        );
      }

      const cleanName =
        targetUrl.split('#')[0].split('?')[0].split('/').pop() || 'document.docx';

      // Forward to Gotenberg for conversion
      const fileBlob = new Blob([fileBuffer]);
      const formData = new FormData();
      formData.append('files', fileBlob, cleanName);

      const convResp = await fetch(RENDER_CONVERTER_URL, {
        method: 'POST',
        headers: {
          Authorization: basicAuth,
        },
        body: formData,
        signal: AbortSignal.timeout(45000),
      });

      if (!convResp.ok) {
        const errText = await convResp.text();
        console.error('[convert-edge] GET conversion failed:', convResp.status, errText);
        return new Response(
          JSON.stringify({
            error: 'Conversion failed',
            status: convResp.status,
            message: 'The conversion microservice was unable to process the document.',
          }),
          {
            status: convResp.status,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
          }
        );
      }

      const pdfBytes = await convResp.arrayBuffer();
      const rawBase = cleanName.replace(/\.[^/.]+$/, '');
      const safeBase = rawBase.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^[._-]+/, '') || 'document';

      // Return PDF with long-lived Edge & CDN cache headers
      return new Response(pdfBytes, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="${safeBase}.pdf"`,
          'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400',
        },
      });
    } catch (err: any) {
      console.error('[convert-edge] GET unhandled conversion exception:', err);
      return new Response(
        JSON.stringify({
          error: 'Internal Server Error',
          message: 'An error occurred while converting the document',
        }),
        {
          status: 500,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
        }
      );
    }
  }

  // 3. POST: On-the-fly multipart file conversion
  if (request.method === 'POST') {
    try {
      // SEC-02: Enforce payload size limit prior to parsing form data
      const reqContentLength = parseInt(request.headers.get('content-length') || '0', 10);
      if (reqContentLength > MAX_DOCUMENT_SIZE) {
        return new Response(
          JSON.stringify({
            error: 'Payload Too Large',
            message: `Uploaded payload exceeds maximum allowed size of 25MB (${reqContentLength} bytes)`,
          }),
          {
            status: 413,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
          }
        );
      }

      const incomingFormData = await request.formData();

      // Ensure single 'files' entry for Gotenberg
      const outFormData = new FormData();
      let fileFound = false;

      for (const [key, value] of incomingFormData.entries()) {
        if (value instanceof Blob) {
          if (value.size > MAX_DOCUMENT_SIZE) {
            return new Response(
              JSON.stringify({
                error: 'Payload Too Large',
                message: `Uploaded file exceeds maximum allowed size of 25MB (${value.size} bytes)`,
              }),
              {
                status: 413,
                headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
              }
            );
          }

          if (!fileFound) {
            let fileName = (value as File).name || 'document.docx';
            if (!fileName.includes('.') || fileName === 'blob' || fileName === 'convert') {
              const mime = value.type;
              const base = fileName.replace(/\.[^/.]+$/, '');
              if (mime.includes('sheet') || mime.includes('excel') || mime.includes('xlsx')) {
                fileName = `${base}.xlsx`;
              } else if (mime.includes('presentation') || mime.includes('powerpoint') || mime.includes('pptx')) {
                fileName = `${base}.pptx`;
              } else {
                fileName = `${base}.docx`;
              }
            }
            outFormData.append('files', value, fileName);
            fileFound = true;
          }
        } else if (ALLOWED_CONVERSION_FIELDS.has(key)) {
          // Only pass through known safe conversion options
          outFormData.append(key, value);
        }
      }

      if (!fileFound) {
        return new Response(
          JSON.stringify({
            error: 'No file uploaded',
            message: "Please include a file under field name 'files' or 'file'.",
          }),
          {
            status: 400,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
          }
        );
      }

      const convResp = await fetch(RENDER_CONVERTER_URL, {
        method: 'POST',
        headers: {
          Authorization: basicAuth,
        },
        body: outFormData,
        signal: AbortSignal.timeout(45000),
      });

      if (!convResp.ok) {
        const errDetail = await convResp.text();
        console.error('[convert-edge] POST conversion failed:', convResp.status, errDetail);
        return new Response(
          JSON.stringify({
            error: 'Conversion service failed',
            status: convResp.status,
            message: 'The conversion microservice was unable to process the uploaded file.',
          }),
          {
            status: convResp.status,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
          }
        );
      }

      const pdfBytes = await convResp.arrayBuffer();

      return new Response(pdfBytes, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/pdf',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
        },
      });
    } catch (err: any) {
      console.error('[convert-edge] POST unhandled upload exception:', err);
      return new Response(
        JSON.stringify({
          error: 'Error processing upload',
          message: 'An error occurred while processing the uploaded file',
        }),
        {
          status: 500,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
        }
      );
    }
  }

  return new Response(JSON.stringify({ error: 'Method Not Allowed' }), {
    status: 405,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}
