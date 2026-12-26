import { Duration, Effect, Layer } from 'effect';
import { RpcClient, RpcSerialization } from 'effect/rpc';
import { Socket } from 'effect/socket';

interface ReviewPort {
  postMessage: (data: Uint8Array) => void;
  close: () => void;
  start: () => void;
}

export const clientProtocol = RpcClient.layerProtocolSocket({
  retryTransientErrors: false,
  // A busy computer can keep the host silent for long, and a new connection would not know the
  // review. A host that ends closes the connection, so nothing needs to ask whether it is there.
  pingInterval: Duration.infinity,
}).pipe(Layer.provide(RpcSerialization.layerJson));

export const portSocket = (
  port: ReviewPort,
  listen: (receive: (data: unknown) => void, close: () => void) => void,
): Effect.Effect<Socket.Socket> => {
  return Socket.fromTransformStream(
    Effect.sync(() => {
      let closed = false;

      return {
        readable: new ReadableStream<Uint8Array>({
          start(controller) {
            listen(
              (data) => {
                if (!closed && data instanceof Uint8Array) {
                  controller.enqueue(data);
                }
              },
              () => {
                if (!closed) {
                  closed = true;
                  controller.close();
                }
              },
            );

            port.start();
          },
          cancel() {
            closed = true;
            port.close();
          },
        }),
        writable: new WritableStream<Uint8Array>({
          write(data) {
            port.postMessage(data);
          },
          close() {
            port.close();
          },
        }),
      };
    }),
  );
};

export const messageSocket = (port: MessagePort): Effect.Effect<Socket.Socket> =>
  portSocket(port, (receive, close) => {
    port.addEventListener('message', (event) => {
      receive(event.data);
    });

    port.addEventListener('close', close);
  });
