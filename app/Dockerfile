FROM node:20-alpine

WORKDIR /app

COPY app/package.json app/package-lock.json* ./
RUN npm install

COPY app ./

ARG VITE_API_BASE=http://localhost:8080
ENV VITE_API_BASE=$VITE_API_BASE
RUN npm run build

EXPOSE 5173
CMD ["npx", "vite", "preview", "--host", "0.0.0.0", "--port", "5173"]
