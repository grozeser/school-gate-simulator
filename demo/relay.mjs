import http from 'node:http';

http.createServer((request, response) => {
  const path = request.url;
  if (request.method !== 'POST' ||
      (path !== '/api/passages' && path !== '/api/devices/gate-demo-01/heartbeat')) {
    response.writeHead(404).end();
    return;
  }
  const headers = { ...request.headers, host: 'api:8080', connection: 'close' };
  const drop = headers['x-gate-demo-drop'] === '1';
  delete headers['x-gate-demo-drop'];
  const upstream = http.request({
    hostname: 'api', port: 8080, path, method: 'POST', headers,
    timeout: 2500,
  }, (reply) => {
    if (drop && path === '/api/passages' && reply.statusCode === 201) {
      reply.resume();
      reply.on('end', () => {
        console.log(new Date().toISOString(), 'dropped committed response', headers.traceparent);
        response.destroy();
      });
      return;
    }
    response.writeHead(reply.statusCode, reply.headers);
    reply.on('error', () => response.destroy());
    reply.pipe(response);
  });
  upstream.on('timeout', () => upstream.destroy());
  upstream.on('error', () => {
    if (response.headersSent) response.destroy();
    else response.writeHead(503).end();
  });
  request.on('aborted', () => upstream.destroy());
  request.pipe(upstream);
}).listen(8081, '0.0.0.0');
