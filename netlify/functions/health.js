export default async (request, context) => {
  return new Response(JSON.stringify({ ok: true, service: 'helpconfig', ts: Date.now() }), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8'
    }
  });
};
