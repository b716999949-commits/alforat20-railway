FROM node:22.23.5-bookworm-slim
WORKDIR /app
# This is the reviewed source, not an opaque archive of an older version.
COPY runtime/ ./
ENV NODE_ENV=production PORT=8000
EXPOSE 8000
CMD ["node","server.mjs"]
