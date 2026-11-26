const config = require('../');
const toClientOptions = config.toElasticsearchClientOptions;

module.exports.tests = {};

const urls = options => options.nodes.map(node => node.url.href);
const basic = auth => `Basic ${Buffer.from(auth).toString('base64')}`;

module.exports.tests.defaults = test => {
  test('default config', t => {
    const options = toClientOptions(config.generateDefaults().esclient);
    t.deepEqual(urls(options), ['http://localhost:9200/']);
    t.equal(options.requestTimeout, 120000, 'converted to a number');
    t.deepEqual(Object.keys(options).sort(), ['nodes', 'requestTimeout'], 'legacy settings removed');
    t.end();
  });

  test('partial host object is merged with the default host', t => {
    const merged = config.generateCustom({ esclient: { hosts: [{ host: 'elasticsearch' }] } });
    t.deepEqual(urls(toClientOptions(merged.esclient)), ['http://elasticsearch:9200/']);
    t.end();
  });

  test('empty config', t => {
    t.deepEqual(urls(toClientOptions({})), ['http://localhost:9200/']);
    t.deepEqual(urls(toClientOptions(undefined)), ['http://localhost:9200/']);
    t.end();
  });

  test('input is not modified', t => {
    const input = { requestTimeout: '100', apiVersion: '7.x', hosts: [{ host: 'a', auth: 'u:p' }] };
    const copy = JSON.parse(JSON.stringify(input));
    toClientOptions(input);
    t.deepEqual(input, copy);
    t.end();
  });
};

module.exports.tests.hosts = test => {
  const cases = [
    ['string without a port', 'localhost', 'http://localhost/'],
    ['string with a port', 'es:9201', 'http://es:9201/'],
    ['https string without a port', 'https://es', 'https://es/'],
    ['string with a path', 'http://es:9200/prefix', 'http://es:9200/prefix'],
    ['empty object', {}, 'http://localhost:9200/'],
    ['object without a port', { host: 'es' }, 'http://es:9200/'],
    ['object with a string port', { host: 'es', port: '9300' }, 'http://es:9300/'],
    ['object with a trailing colon on the protocol', { protocol: 'https:', host: 'es', port: 443 }, 'https://es/'],
    ['object with a path', { host: 'es', path: 'prefix' }, 'http://es:9200/prefix']
  ];

  cases.forEach(([name, host, expected]) => {
    test(name, t => {
      t.deepEqual(urls(toClientOptions({ hosts: [host] })), [expected]);
      t.end();
    });
  });

  test('hosts may be a single value', t => {
    t.deepEqual(urls(toClientOptions({ hosts: 'es:9200' })), ['http://es:9200/']);
    t.end();
  });

  test('host takes priority over hosts', t => {
    t.deepEqual(urls(toClientOptions({ host: 'a:9200', hosts: ['b:9200'] })), ['http://a:9200/']);
    t.end();
  });

  test('multiple hosts', t => {
    t.deepEqual(urls(toClientOptions({ hosts: ['a:9200', { host: 'b' }] })), ['http://a:9200/', 'http://b:9200/']);
    t.end();
  });

  test('unsupported host settings are rejected', t => {
    t.throws(() => toClientOptions({ hosts: [{ host: 'es', headers: { key: 'value' } }] }), /unsupported host settings: headers/);
    t.end();
  });
};

module.exports.tests.auth = test => {
  test('credentials in a URL move to a header', t => {
    const node = toClientOptions({ hosts: 'http://user:p%40ss@es:9200' }).nodes[0];
    t.equal(node.url.href, 'http://es:9200/');
    t.equal(node.headers.authorization, basic('user:p@ss'));
    t.end();
  });

  test('each node only gets its own credentials', t => {
    const nodes = toClientOptions({ hosts: [{ host: 'a', auth: 'a:1' }, 'http://b:2@b:9200', { host: 'c' }] }).nodes;
    t.deepEqual(nodes.map(n => n.headers), [{ authorization: basic('a:1') }, { authorization: basic('b:2') }, {}]);
    t.equal(new Set(nodes.map(n => n.headers)).size, 3, 'headers objects are not shared');
    t.end();
  });

  test('httpAuth applies to hosts without their own credentials', t => {
    const nodes = toClientOptions({ httpAuth: 'g:0', hosts: [{ host: 'a', auth: 'a:1' }, { host: 'b' }] }).nodes;
    t.deepEqual(nodes.map(n => n.headers.authorization), [basic('a:1'), basic('g:0')]);
    t.end();
  });
};

module.exports.tests.settings = test => {
  test('ssl becomes tls on every node', t => {
    const ssl = { ca: 'cert', rejectUnauthorized: false };
    const nodes = toClientOptions({ ssl, hosts: ['https://a:9200', 'https://b:9200'] }).nodes;
    t.deepEqual(nodes.map(n => n.tls), [ssl, ssl]);
    t.end();
  });

  test('certificate verification is not disabled by default', t => {
    t.equal(toClientOptions({ hosts: 'https://es:9200' }).nodes[0].tls, undefined);
    t.end();
  });

  test('numeric strings are converted and other settings pass through', t => {
    const options = toClientOptions({ requestTimeout: '100', maxRetries: '0', sniffOnStart: true });
    t.equal(options.requestTimeout, 100);
    t.equal(options.maxRetries, 0);
    t.equal(options.sniffOnStart, true);
    t.end();
  });

  ['node', 'nodes', 'cloud'].forEach(key => {
    test(`${key} takes priority over the default hosts`, t => {
      const merged = config.generateCustom({ esclient: { [key]: 'value' } });
      const options = toClientOptions(merged.esclient);
      t.equal(options[key], 'value');
      t.equal(options.hosts, undefined);
      t.equal(Object.keys(options).length, 2, 'only the connection setting and requestTimeout');
      t.end();
    });
  });
};

module.exports.tests.warnings = test => {
  const warnings = esclient => {
    const original = console.warn;
    const messages = [];
    console.warn = message => messages.push(message);
    try {
      toClientOptions(esclient);
    } finally {
      console.warn = original;
    }
    return messages;
  };

  test('no warning for the default config', t => {
    t.deepEqual(warnings(config.generateDefaults().esclient), []);
    t.end();
  });

  test('no warning for a modern config merged with the defaults', t => {
    const merged = config.generateCustom({ esclient: { nodes: ['http://es:9200'] } });
    t.deepEqual(warnings(merged.esclient), []);
    t.end();
  });

  test('one warning names the legacy settings without their values', t => {
    const merged = config.generateCustom({ esclient: { hosts: [{ host: 'es' }], httpAuth: 'user:secret' } });
    const messages = warnings(merged.esclient);
    t.equal(messages.length, 1);
    t.match(messages[0], /detected: hosts, httpAuth\. /);
    t.notOk(messages[0].includes('secret'));
    t.end();
  });

  test('legacy settings are reported alongside modern ones', t => {
    const messages = warnings({ node: 'http://es:9200', ssl: { rejectUnauthorized: false } });
    t.match(messages[0], /detected: ssl\. /);
    t.end();
  });
};

module.exports.all = tape => {
  function test(name, testFunction) {
    return tape(`toElasticsearchClientOptions: ${name}`, testFunction);
  }

  Object.values(module.exports.tests).forEach(testCase => testCase(test));
};
