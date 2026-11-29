import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { keys } from "../api/hooks";
import type { Issue, Page, StreamMessage } from "../api/types";

export type StreamState = "connecting" | "live" | "offline";

/** Applies a stream message to cached queries instead of refetching everything. */
export function applyStreamMessage(client: QueryClient, org: string, project: string, message: StreamMessage) {
  const incoming = message.issue;
  client.setQueryData<Issue>(keys.issue(incoming.id), (old) => (old ? { ...old, ...incoming } : old));
  // An open issue page shows the latest event and its tags: fetch the new occurrence.
  client.invalidateQueries({ queryKey: keys.event(incoming.id, "latest") });
  client.invalidateQueries({ queryKey: keys.tags(incoming.id) });

  let found = false;
  for (const [key, page] of client.getQueriesData<Page<Issue>>({ queryKey: keys.issues(org, project) })) {
    if (!page?.results?.some((issue) => issue.id === incoming.id)) continue;
    found = true;
    const [, , , filters, cursor] = key as ReturnType<typeof keys.issueList>;
    if (cursor) {
      // A later page: the issue may now belong on an earlier one, so let the server re-page it.
      client.invalidateQueries({ queryKey: key, exact: true });
      continue;
    }
    const results = page.results.map((issue) =>
      issue.id !== incoming.id
        ? issue
        : { ...issue, ...incoming, stats_24h: bumpSparkline(issue.stats_24h, incoming.times_seen - issue.times_seen) },
    );
    // Keep the server's order (sort field descending, then newest id) so an issue that just
    // happened again moves to the top under "Last seen", or up the list under "Events".
    const sort = filters?.sort ?? "last_seen";
    results.sort((a, b) => compareDesc(a[sort], b[sort]) || b.id - a.id);
    client.setQueryData<Page<Issue>>(key, { ...page, results });
  }

  if (message.type === "issue.created" || !found) {
    // New issue (or one not on screen): let the list refetch with the right filters/sort.
    client.invalidateQueries({ queryKey: keys.issues(org, project) });
  }
  client.invalidateQueries({ queryKey: ["stats", org, project] });
}

function compareDesc(a: string | number, b: string | number) {
  if (typeof a === "number" && typeof b === "number") return b - a;
  return Date.parse(String(b)) - Date.parse(String(a));
}

function bumpSparkline(series: Issue["stats_24h"], delta: number) {
  if (!series?.length || delta <= 0) return series;
  const copy = series.map(([t, c]) => [t, c] as [number, number]);
  copy[copy.length - 1][1] += delta;
  return copy;
}

export function useProjectStream(org: string, project: string, projectId: number | undefined): StreamState {
  const client = useQueryClient();
  const [state, setState] = useState<StreamState>("connecting");

  useEffect(() => {
    if (!projectId) return;
    let socket: WebSocket | null = null;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;

    const connect = () => {
      const scheme = window.location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${scheme}://${window.location.host}/ws/projects/${projectId}/`);
      setState("connecting");
      socket.onopen = () => {
        if (retry > 0) client.invalidateQueries({ queryKey: keys.issues(org, project) }); // catch up
        retry = 0;
        setState("live");
      };
      socket.onmessage = (event) => applyStreamMessage(client, org, project, JSON.parse(event.data));
      socket.onclose = (event) => {
        setState("offline");
        if (closed || event.code === 4403) return;
        retry += 1;
        timer = setTimeout(connect, Math.min(500 * 2 ** retry, 5000));
      };
    };
    connect();

    // Coming back to the tab or the network: reconnect now instead of waiting for the timer.
    const reconnectNow = () => {
      if (closed || document.visibilityState !== "visible") return;
      if (socket && socket.readyState !== WebSocket.CLOSED) return;
      clearTimeout(timer);
      connect();
    };
    document.addEventListener("visibilitychange", reconnectNow);
    window.addEventListener("online", reconnectNow);
    window.addEventListener("focus", reconnectNow);

    return () => {
      closed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", reconnectNow);
      window.removeEventListener("online", reconnectNow);
      window.removeEventListener("focus", reconnectNow);
      socket?.close();
    };
  }, [client, org, project, projectId]);

  return state;
}
