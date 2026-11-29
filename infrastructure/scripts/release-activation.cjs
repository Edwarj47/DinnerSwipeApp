function activation(env) {
  const mode = env.MODE;
  if (
    !["staging", "release"].includes(mode) ||
    !["none", "web", "api", "api-web", "api-worker-web"].includes(env.SCOPE)
  )
    throw Error("Invalid release activation request");
  if (mode === "staging") {
    if (
      !["staging-v1", "reviewed-v1"].includes(env.ENABLED) ||
      env.STAGING_READY !== "reviewed-v1"
    )
      throw Error("Protected staging prerequisites are not activated");
  } else if (
    env.ENABLED !== "reviewed-v1" ||
    (env.SCOPE !== "none" && env.VPS_READY !== "reviewed-v1")
  )
    throw Error("Protected production prerequisites are not activated");
  return {
    staging: true,
    production: mode === "release",
    mobile: mode === "release",
  };
}
if (require.main === module) {
  try {
    activation(process.env);
    console.log("Selected protected release prerequisites verified.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { activation };
