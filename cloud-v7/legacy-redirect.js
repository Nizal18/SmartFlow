export default {
  async fetch(request) {
    const target = 'https://smartflow.nizal-dev.workers.dev';
    const url = new URL(request.url);

    if (!['GET','HEAD'].includes(request.method) ||
        url.pathname.startsWith('/api/') ||
        url.pathname.startsWith('/auth/')) {
      return new Response('NexFlow moved to SmartFlow. Please sign in at ' + target, {
        status: 410
      });
    }

    return new Response(null, {
      status: 301,
      headers: {
        Location: target,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer'
      }
    });
  }
};
