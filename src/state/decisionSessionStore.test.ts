import type { Restaurant } from "@/domain/models";
import { useDecisionSessionStore } from "./decisionSessionStore";

function makeRestaurant(id: string): Restaurant {
  return {
    id,
    name: id,
    sourceType: "manual",
    desireLevel: 3,
    favorite: false,
    personalRating: 0,
    hallOfFame: false,
    visited: false,
    visitCount: 0,
    archived: false,
    tags: [],
    genres: [],
    areas: [],
    lists: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("decisionSessionStore", () => {
  beforeEach(() => {
    useDecisionSessionStore.getState().reset();
  });

  it("moves the head of the queue into history on swipe", () => {
    const store = useDecisionSessionStore.getState();
    store.start("s1", "swipe", {}, [makeRestaurant("a"), makeRestaurant("b")]);

    useDecisionSessionStore.getState().swipe("kept");

    const state = useDecisionSessionStore.getState();
    expect(state.queue.map((r) => r.id)).toEqual(["b"]);
    expect(state.history).toEqual([
      { restaurant: expect.objectContaining({ id: "a" }), result: "kept" },
    ]);
  });

  it("restores the last swiped card to the front of the queue on undo", () => {
    const store = useDecisionSessionStore.getState();
    store.start("s1", "swipe", {}, [makeRestaurant("a"), makeRestaurant("b")]);
    useDecisionSessionStore.getState().swipe("rejected");

    useDecisionSessionStore.getState().undo();

    const state = useDecisionSessionStore.getState();
    expect(state.queue.map((r) => r.id)).toEqual(["a", "b"]);
    expect(state.history).toHaveLength(0);
  });

  it("ignores swipe on an empty queue and undo with no history", () => {
    const store = useDecisionSessionStore.getState();
    store.start("s1", "swipe", {}, []);

    useDecisionSessionStore.getState().swipe("kept");
    useDecisionSessionStore.getState().undo();

    const state = useDecisionSessionStore.getState();
    expect(state.queue).toHaveLength(0);
    expect(state.history).toHaveLength(0);
  });
});
