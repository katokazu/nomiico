import { fetchOgp } from "./ogp";

describe("fetchOgp", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("resolves a relative og:image against the response url", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      url: "https://example.com/restaurants/123",
      headers: {
        get: (name: string) => (name.toLowerCase() === "content-type" ? "text/html" : null),
      },
      text: async () => `
        <html>
          <head>
            <meta property="og:title" content="町中華" />
            <meta property="og:image" content="/images/shop.jpg" />
          </head>
        </html>
      `,
    } as Response);

    const result = await fetchOgp("https://example.com/restaurants/123");

    expect(result?.title).toBe("町中華");
    expect(result?.imageUrl).toBe("https://example.com/images/shop.jpg");
  });
});
