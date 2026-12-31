import { type EndpointShape, offers } from "./tool-registry.js";

/**
 * What the server tells an agent when it connects (ADR 0131): how to get to an
 * answer in few rounds. Not every client passes this on to the model, so the
 * descriptions of `search_knowledge` and `read_sections` say it as well.
 *
 * None for people, whose editor needs none, and none where the endpoint does
 * not offer both tools: it would name something the agent does not have.
 */
export function agentInstructions(shape: EndpointShape): string | undefined {
  if (shape.actor !== "agent" || !offers(shape, "search_knowledge") || !offers(shape, "read_sections")) {
    return undefined;
  }
  return (
    "How to answer a question from this knowledge base: " +
    "1. Search once with search_knowledge. " +
    "2. If it did not bring the whole text of what you need, choose by title, state and excerpt, " +
    "and read all the sections that fit with one call of read_sections. " +
    "3. Only if something is still missing, follow the edges that matter and read their targets, again in one call. " +
    "4. Answer, and name the sections you used. " +
    "Name exceptions and open contradictions, and say so if something is not here or not confirmed. " +
    "Do not search again with similar words: they find the same sections."
  );
}
