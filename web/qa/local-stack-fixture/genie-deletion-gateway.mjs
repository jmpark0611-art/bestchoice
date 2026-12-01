// Test-only gateway. It never chooses a database or creates a session.
export function deletionFixtureHandler({ verify, submit, status }) {
  const response = (body, code) => Response.json(body, {
    status: code,
    headers: { 'Cache-Control': 'no-store' },
  });
  return async (request) => {
    const url = new URL(request.url);
    if (url.origin !== 'http://127.0.0.1:55321' || url.search) return response({}, 404);
    const start = request.method === 'POST' && url.pathname === '/genie-fixture/deletion';
    const match = request.method === 'GET' && /^\/genie-fixture\/deletion\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(url.pathname);
    if (!start && !match) return response({}, 404);
    const token = /^Bearer ([\w.-]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
    if (!token) return response({}, 401);
    try {
      const session = await verify(token);
      if (!session) return response({}, 401);
      if (start && request.body !== null) return response({}, 400);
      const observed = start ? await submit(session) : await status(session, match[1]);
      return observed ? response(observed, 200) : response({}, 404);
    } catch {
      return response({}, 503);
    }
  };
}