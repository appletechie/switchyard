// Run with --registry to print the absolute paths needed by this checkout.
// As a child process, count input bytes without storing or repeating the request.
'use strict';

if (process.argv[2] === '--registry') {
  console.log(JSON.stringify([{
    id: 'demo',
    label: 'Local demo',
    command: process.execPath,
    args: [__filename],
    format: 'text',
    models: ['small', 'large'],
    modelFlag: '--model'
  }], null, 2));
} else {
  const model = process.argv[2] === '--model' ? process.argv[3] : 'default';
  let bytes = 0;
  process.stdin.on('data', chunk => { bytes += chunk.length; });
  process.stdin.on('end', () => {
    console.log('Local demo received ' + bytes + ' bytes using ' + model + '. No model was contacted.');
  });
}
