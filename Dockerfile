FROM node:24-alpine AS base

# set working directory
WORKDIR /flow-library

# install git
RUN apk add --no-cache git

# copy project file
COPY ./package.json ./package-lock.json ./
RUN npm ci
COPY . .
CMD npm run dev
