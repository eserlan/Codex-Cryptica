import type { Page } from "@playwright/test";

/**
 * Stands in for PeerJS and the host: the connection opens at once and the host
 * sends `graph`. What the guest sends is kept in `sessionStorage.sentToHost`,
 * so it can still be read after a page load.
 */
export async function mockHostPeer(page: Page, graph: unknown) {
  await page.addInitScript((data) => {
    localStorage.setItem("codex_skip_landing", "true");
    localStorage.setItem(
      "codex-cryptica-help-state",
      JSON.stringify({ completedTours: ["initial-onboarding"] }),
    );

    // Mock the PeerJS constructor and its methods
    (window as any).Peer = class MockPeer {
      onopenCallback: (id: string) => void = () => {};
      onconnectionCallback: (conn: any) => void = () => {};
      activeConnections: any[] = [];

      constructor(_id: string | undefined, _options: any) {
        (window as any).mockPeerInstance = this;
        // Simulate the 'open' event with a slight delay
        setTimeout(() => {
          const mockId = "mock-guest-peer";
          this.onopenCallback(mockId);
        }, 100);
      }

      on(event: string, callback: (arg: any) => void) {
        if (event === "open") this.onopenCallback = callback;
        if (event === "connection") this.onconnectionCallback = callback;
      }

      connect(_peerId: string) {
        const mockConnection = {
          onopenCallback: () => {},
          onmessageCallback: (_data: any) => {},
          oncloseCallback: () => {},
          onerrorCallback: (_err: any) => {},
          on: (event: string, callback: (..._args: any[]) => void) => {
            if (event === "open") mockConnection.onopenCallback = callback;
            if (event === "data") mockConnection.onmessageCallback = callback;
            if (event === "close") mockConnection.oncloseCallback = callback;
            if (event === "error") mockConnection.onerrorCallback = callback;
          },
          send: (data: any) => {
            ((window as any).sentToHost ??= []).push(data);
            sessionStorage.setItem(
              "sentToHost",
              JSON.stringify((window as any).sentToHost),
            );
          },
          close: () => {
            mockConnection.oncloseCallback();
          },
          simulateData: (data: any) => {
            mockConnection.onmessageCallback(data);
          },
        };

        this.activeConnections.push(mockConnection);

        // Simulate successful connection immediately
        setTimeout(() => {
          mockConnection.onopenCallback();
          // Simulate receiving initial graph data from the host
          setTimeout(() => {
            mockConnection.onmessageCallback({
              type: "GRAPH_SYNC",
              payload: data,
            });
          }, 500);
        }, 100);
        return mockConnection;
      }

      destroy() {}
    };
  }, graph);
}
