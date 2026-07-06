import { submitContact, submitFeedback } from "./contact";

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true });
  global.fetch = fetchMock;
});

it("posts feedback to the fixed https endpoint", async () => {
  await submitFeedback({ message: "  ホームの今日の一店が便利です  " });

  expect(fetchMock).toHaveBeenCalledWith(
    "https://replace-me.invalid/nomiico/feedback",
    expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ "Content-Type": "application/json" }),
      body: expect.stringContaining("ホームの今日の一店が便利です"),
    }),
  );
});

it("posts contact contents with reply address and developer recipient", async () => {
  await submitContact({ email: "user@example.com", message: "予算フィルタを増やしたいです" });

  const body = JSON.parse(fetchMock.mock.calls[0][1].body);
  expect(fetchMock).toHaveBeenCalledWith(
    "https://replace-me.invalid/nomiico/contact",
    expect.objectContaining({ method: "POST" }),
  );
  expect(body).toMatchObject({
    kind: "contact",
    to: "developer@example.invalid",
    replyTo: "user@example.com",
    message: "予算フィルタを増やしたいです",
  });
});

it("rejects invalid contact email before sending", async () => {
  await expect(submitContact({ email: "not-email", message: "本文" })).rejects.toThrow(
    "valid email is required",
  );
  expect(fetchMock).not.toHaveBeenCalled();
});
