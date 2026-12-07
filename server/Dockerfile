FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app
COPY pom.xml .
COPY src src
RUN --mount=type=cache,target=/root/.m2 mvn -B -ntp verify dependency:copy -Dartifact=io.opentelemetry.javaagent:opentelemetry-javaagent:2.34.0 -DoutputDirectory=/agent
FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /app/target/gate-1.0.0.jar app.jar
COPY --from=build /agent/opentelemetry-javaagent-2.34.0.jar agent.jar
USER 10001
ENTRYPOINT ["java", "-javaagent:agent.jar", "-jar", "app.jar"]
