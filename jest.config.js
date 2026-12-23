module.exports = {
  preset: "jest-expo",
  // .claude等はrootDir配下だけを除外する(絶対パス全体へのマッチだと
  // .claude/worktrees配下のワークツリーで全テストが除外されてしまう)。
  testPathIgnorePatterns: [
    "/node_modules/",
    "<rootDir>/.expo/",
    "<rootDir>/.claude/",
    "<rootDir>/e2e/",
  ],
  setupFiles: ["<rootDir>/jest.setup.js"],
};
