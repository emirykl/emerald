// Separate entry point, so browsers that only need types never load it.
import schema from "../../../schema/emerald.schema.json" with { type: "json" };

export { schema };
