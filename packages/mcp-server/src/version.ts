import { version } from "../../../package.json";

/**
 * The version of taflux, as the server announces itself and as the operations
 * report names it (ADR 0065). It stands only in the package.json at the top of
 * the repository (ADR 0127); the build copies it into dist/.
 */
export const SERVER_VERSION: string = version;
