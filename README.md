# Nthawi's Furniture

A responsive, installable furniture storefront inspired by the supplied mobile-shop reference. The site includes a searchable product collection, categories, sorting, product details, saved items, and a shopping bag that stays on the visitor's device.

The catalogue is illustrative sample data for the storefront design. Confirm actual products, stock, prices, ratings, and imagery with Nthawi's Furniture before launch.

## Run locally

This is a dependency-free static site. Serve this folder from any local web server and open its URL; service workers and install prompts do not work from a `file://` URL. For example, with Visual Studio Code, the Live Server extension can serve the project.

## Install on mobile and desktop

Deploy the site to an HTTPS host, then use the browser's install option on Android or Windows. On iPhone and iPad, open the site in Safari and choose **Add to Home Screen**. The app shell and catalogue are cached for repeat visits.

## Shared catalogue for other clients

The website reads its product catalogue from [`data/products.json`](./data/products.json). Once deployed, this JSON file is a versioned, read-only catalogue endpoint that Android, iOS, Windows, and web clients can all fetch from the same origin. Keep product IDs stable when editing the catalogue.

The cart, saved items, newsletter form, and checkout are currently browser-side demo interactions. Cart state is local to each browser and does not synchronize between devices. Shared inventory, customer accounts, order placement, payments, and cross-client cart sync need a hosted API and database; this project intentionally does not pretend those services are connected.

## Product catalogue fields

Each product has an `id`, `name`, `category`, `price` (in MWK), `rating`, `reviewCount`, image URL and accessible image text, and a short `description`. The current ratings, review counts, and other catalogue values are placeholders. `badge` and `originalPrice` are optional.

## Hosting

The site can be hosted on any static HTTPS platform, including GitHub Pages. Publish the contents of this folder as the site root so `data/products.json`, the manifest, and the service worker are available at their expected paths.
