import { Flow } from "@smthrs/flow"
import { Node } from "@smthrs/plan"
import { CiJob } from "@smthrs/sandbox"
import { Schema } from "effect"

export default Flow.make("ci", {
  description: "Check the pushed or proposed commit on Smithers.",
  capabilities: ["sandbox:job"],
  modelInvocable: false,
  payload: { run: Schema.String, repo: Schema.String, sha: Schema.String, ref: Schema.String },
  success: Schema.Record(Schema.String, CiJob.Result),
  body: (target) => Node.all({
    "test": CiJob.make("test", { steps: [{"name":"install","run":"CI=true pnpm install --frozen-lockfile"},{"name":"check","run":"CI=true pnpm run test"}] }).call(target),
    "lint": CiJob.make("lint", { steps: [{"name":"install","run":"CI=true pnpm install --frozen-lockfile"},{"name":"check","run":"CI=true pnpm run lint"}] }).call(target),
    "build": CiJob.make("build", { steps: [{"name":"install","run":"CI=true pnpm install --frozen-lockfile"},{"name":"check","run":"CI=true pnpm run build"}] }).call(target)
  })
})
