**[Try the live app](https://kamal3148.github.io/retail-restock-manager/)**

# Retail Restock Manager

A mobile-friendly checklist for counting shelf shortages, picking stock from the back room, and reviewing completed restocks. It is designed for convenience stores, grocery stores, and vape shops that restock cigarettes, vape products, or other items sold in cartons.

## How a shift works

1. **Count** what needs to be replenished. Enter your name and the carton quantity needed for each item.
2. **Generate Restock List** to create a picking batch.
3. **Pick** the stock you find. Confirm the actual quantity for multi-carton requests, or mark an item unavailable if you find none. If you request two cartons and pick one, the app records one collected and one unavailable.
4. **Complete** the batch once every item is accounted for. Open **History** to review the original requests, actual collections, and shortages.

## Use it for your store

The app is a static website with no build step. Set your store label and page title in `index.html`. In `catalog.js`, replace the example brand groups and product names with your own. Keep product names unique and avoid renaming entries while a count draft is in progress. Existing batches retain the product names saved when their lists were generated.

Host the app on an HTTPS static website. On iPhone, open the site in Safari and use **Share → Add to Home Screen** for quick access.

## Where records are saved

Drafts, open batches, and completed restocks are saved in IndexedDB in the browser or Home Screen web app you use. Records do not sync between devices or website addresses. Clearing site data can erase saved records.

Anyone who can open a deployment can see its bundled catalog. If your store catalog is internal, use a host that requires employee sign-in before sharing the link.
