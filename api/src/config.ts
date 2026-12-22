export type ApiConfig = {
  port: number;
  frontendOrigins: readonly string[];
  mongoUri: string;
};

export function readApiConfig(environment: NodeJS.ProcessEnv): ApiConfig {
  const portValue = environment.PORT ?? "4000";
  const port = Number(portValue);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be a valid TCP port.");
  }

  const frontendOrigins = (
    environment.FRONTEND_ORIGIN ?? "http://localhost:3000"
  )
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);

  if (frontendOrigins.length === 0) {
    throw new Error("FRONTEND_ORIGIN must contain at least one origin.");
  }

  if (environment.NODE_ENV === "production" && !environment.MONGODB_URI) {
    throw new Error("MONGODB_URI is required in production.");
  }

  return {
    port,
    frontendOrigins,
    mongoUri:
      environment.MONGODB_URI ?? "mongodb://127.0.0.1:27017/umbra_tic_tac_toe",
  };
}
