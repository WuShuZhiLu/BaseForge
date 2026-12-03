function normalizeVersion(version) {
  return String(version || "").replace(/^v/, "").trim();
}

function requiredMacReleaseAssets(version) {
  const normalized = normalizeVersion(version);
  if (!normalized) throw new Error("release version is required");
  return [
    `BaseForge-${normalized}-x64.dmg`,
    `BaseForge-${normalized}-arm64.dmg`,
    "latest-mac.yml",
  ];
}

function findMissingMacReleaseAssets(assetNames, version) {
  const available = new Set(Array.from(assetNames || [], (name) => String(name)));
  return requiredMacReleaseAssets(version).filter((name) => !available.has(name));
}

function assertCompleteMacReleaseAssets(assetNames, version, source = "macOS release assets") {
  const missing = findMissingMacReleaseAssets(assetNames, version);
  if (missing.length > 0) {
    throw new Error(`${source} incomplete; missing: ${missing.join(", ")}`);
  }
  return requiredMacReleaseAssets(version);
}

module.exports = {
  assertCompleteMacReleaseAssets,
  findMissingMacReleaseAssets,
  requiredMacReleaseAssets,
};
