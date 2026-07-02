module.exports = {
  preset: "jest-expo",
  testPathIgnorePatterns: ["/node_modules/", "/.expo/", "/.claude/"],
  setupFiles: ["<rootDir>/jest.setup.js"],
};
