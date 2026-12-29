
// The suite supplies its own config fixtures; never load a developer's override.
delete process.env.PELIAS_CONFIG;

var tape = require('tape');
var common = {};

var tests = [
  require('./interface.js'),
  require('./generate.js')
];

tests.map(function(t) {
  t.all(tape, common);
});
