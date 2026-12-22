import { Worker } from 'worker_threads';

/**
 * HEIC с iPhone → JPEG в отдельном потоке: декодер написан на WASM/JS и считает около секунды на фото,
 * в основном потоке на это время вставал весь сервер. Одновременно — один файл (сервер небольшой).
 *
 * Код потока — строкой: так он одинаково запускается из ts-node, vitest и собранного dist.
 */
const WORKER_CODE = `
const { parentPort, workerData } = require('worker_threads');
const convert = require(workerData.modulePath);
convert({ buffer: Buffer.from(workerData.buffer), format: 'JPEG', quality: workerData.quality })
  .then(jpeg => {
    const bytes = new Uint8Array(jpeg);
    parentPort.postMessage(bytes, [bytes.buffer]);
  });
`;

const TIMEOUT_MS = 60_000;

function convertInWorker(buffer: Buffer, quality: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_CODE, {
      eval: true,
      workerData: { buffer, quality, modulePath: require.resolve('heic-convert') },
    });
    const timer = setTimeout(() => {
      reject(new Error('HEIC: превышено время обработки'));
      void worker.terminate();
    }, TIMEOUT_MS);
    worker.once('message', (jpeg: Uint8Array) => resolve(Buffer.from(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength)));
    // Ошибка в потоке (битый файл) не роняет сервер — только этот вызов
    worker.once('error', reject);
    worker.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`HEIC: поток завершился без результата (код ${code})`));
    });
  });
}

let queue: Promise<unknown> = Promise.resolve();

export function heicToJpeg(buffer: Buffer, quality = 0.92): Promise<Buffer> {
  const run = queue.then(() => convertInWorker(buffer, quality));
  queue = run.catch(() => undefined);
  return run;
}
