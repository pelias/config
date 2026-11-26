const _ = require('lodash');
const defaults = require('../config/defaults.json').esclient;

// settings of the legacy `elasticsearch` client which are translated or have no equivalent
const LEGACY_KEYS = ['host', 'hosts', 'httpAuth', 'ssl', 'apiVersion', 'keepAlive', 'log'];

// the legacy client accepted numeric strings for these
const NUMERIC_KEYS = ['requestTimeout', 'maxRetries'];

// `env` has no effect, but is part of the default config
const HOST_KEYS = ['protocol', 'host', 'port', 'path', 'auth', 'env'];

// the default config contains legacy settings, so only values which differ from it are reported
function warnOnLegacySettings(esclient) {
  const found = LEGACY_KEYS.filter(key =>
    _.has(esclient, key) && !_.isEqual(esclient[key], defaults[key]));

  if (found.length) {
    console.warn(
      `[pelias-config] esclient: deprecated legacy settings detected: ${found.join(', ')}. ` +
      'Please migrate to the `@elastic/elasticsearch` client format (`node`, `nodes` or `cloud`). ' +
      'Support for legacy settings will be removed in a future release.'
    );
  }
}

function parseHostString(host) {
  // like the legacy client, a string without a port uses the protocol default (80 or 443), not 9200
  const url = new URL(/^https?:\/\//i.test(host) ? host : `http://${host}`);
  const auth = url.username ?
    `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}` : undefined;
  url.username = '';
  url.password = '';

  return { url, auth };
}

function parseHostObject(host) {
  const unsupported = _.difference(Object.keys(host), HOST_KEYS);
  if (unsupported.length) {
    throw new Error(`esclient: unsupported host settings: ${unsupported.join(', ')}. Use the \`nodes\` format instead`);
  }

  const protocol = (host.protocol || 'http').replace(/:$/, '');
  const url = new URL(`${protocol}://${host.host || 'localhost'}:${host.port || 9200}`);
  url.pathname = host.path || '';

  return { url, auth: host.auth };
}

function toNode(host, config) {
  const { url, auth = config.httpAuth } = _.isString(host) ? parseHostString(host) : parseHostObject(host);

  // every node needs its own headers object, including nodes without credentials. otherwise the
  // client shares one object between nodes and sends the first node's credentials to all of them
  const node = { url, headers: {} };
  if (auth) {
    node.headers.authorization = `Basic ${Buffer.from(auth).toString('base64')}`;
  }

  if (config.ssl) {
    node.tls = _.clone(config.ssl);
  }

  return node;
}

/**
 * Convert the `esclient` section of a Pelias config into options for the
 * `@elastic/elasticsearch` client. The input is not modified.
 *
 * This is a migration helper: it accepts the current format, plus the most common
 * settings of the legacy `elasticsearch` client format (multiple hosts, HTTPS and
 * username/password).
 *
 * `node`, `nodes` and `cloud` take priority over `host` and `hosts`, because the
 * Pelias default config always contains `hosts`.
 */
function toClientOptions(esclient) {
  warnOnLegacySettings(esclient);

  const options = _.omit(esclient, LEGACY_KEYS);

  NUMERIC_KEYS.forEach(key => {
    const value = options[key];
    if (_.isString(value) && value.trim() !== '' && Number.isFinite(Number(value))) {
      options[key] = Number(value);
    }
  });

  if (options.node || options.nodes || options.cloud) {
    return options;
  }

  const config = esclient || {};

  // the legacy client prefers `host` over `hosts`
  const hosts = _.castArray(config.host || config.hosts || 'http://localhost:9200');
  options.nodes = hosts.map(host => toNode(host, config));

  return options;
}

module.exports = toClientOptions;
