# 🥒 Big Pickle — Sales Desk

A fast, lightweight, and privacy-first local sales desk and ledger dashboard for small businesses, market vendors, and solo creators. Built entirely with vanilla web technologies—no frameworks, no backend, and no tracking.

Everything runs and stays directly in your browser using `localStorage`.

---

## ✨ Features

- **📊 Real-time Revenue & Trend Analysis**:
  - Live revenue metrics dynamically filtered by timeframe (**7D**, **30D**, **Month**, **All**).
  - Dynamic SVG revenue sparkline with smooth area gradient.
  - Trend comparisons showing percentage increases or decreases.

- **🧾 Interactive Till Tape**:
  - A stylized, real-time receipt-style daily register tape.
  - Instant summary of today's total take, sales count, and itemized line breakdown.

- **📈 Key Performance Indicators (KPIs)**:
  - Quick glance at **Transactions**, **Average Sale**, **Items Sold**, and your **Best Day**.

- **📊 Interactive Charts & Top Sellers**:
  - Daily revenue trend chart with hover tooltips.
  - Ranked list of top-performing products by total revenue.

- **📑 Searchable Sales Ledger**:
  - Clean table displaying date, product name, quantity, unit price, total, and source.
  - Live instant search filtering across item names.
  - One-click deletion for individual transactions.

- **📥 CSV Import & Export**:
  - **Drag-and-drop CSV import** with real-time validation, error reporting, and row preview.
  - Built-in downloadable CSV template.
  - One-click CSV export to back up or analyze your data in Excel, Numbers, or Google Sheets.

- **⚙️ Business Customization & Settings**:
  - Configurable business name shown in header and receipt tape.
  - Multi-currency support (**USD `$`, EUR `€`, GBP `£`**) powered by the native `Intl` API.
  - Built-in sample/demo data to test features immediately, with one-click clear.

- **🔒 Privacy & Local-First**:
  - 100% offline capable.
  - Zero cookies, zero third-party trackers, zero server dependencies.
  - Your financial data never leaves your computer.

---

## 🚀 Quick Start

No build tools, package managers, or installation steps required!

### 1. Direct Open
Simply double-click or drag **`index.html`** into any modern web browser (Chrome, Edge, Firefox, Safari).

### 2. Local HTTP Server (Optional)
If you prefer running via a local server:

```bash
# Using Python 3
python -m http.server 3000

# Using Node.js (npx)
npx serve .
```

Then visit `http://localhost:3000` in your browser.

---

## 📂 Project Structure

```text
Big Pickle/
├── index.html     # Semantic HTML5 layout, accessible dialog modals, and SVG icons
├── styles.css     # Modern responsive styling, CSS variables, dark theme aesthetics
├── app.js         # Reactive state management, CSV parsing, charts, and local storage
└── README.md      # Project documentation
```

---

## 📋 CSV Format

When importing external sales data, the CSV parser supports headers or headerless files with the following column layout:

| Column | Name | Type | Example |
| :---: | :--- | :--- | :--- |
| **1** | `date` | `YYYY-MM-DD` | `2026-11-29` |
| **2** | `product` | String | `Dill spear jar, 16 oz` |
| **3** | `quantity`| Number (Integer) | `3` |
| **4** | `price` | Number / Decimal | `8.50` |

### Sample CSV:
```csv
date,product,quantity,price
2026-11-20,Dill spear jar 16oz,4,8.50
2026-11-21,Spicy kimchi pickle,2,9.00
2026-11-22,Sweet relish pint,5,6.00
```
> **Tip:** You can also click **"Download CSV template"** inside the Import dialog within the app.

---

## 🛠️ Built With

- **HTML5**: Semantic tags, accessible `<dialog>` modals, ARIA live regions, SVG graphics.
- **Modern CSS**: Custom properties (CSS variables), CSS Grid & Flexbox, smooth micro-interactions, responsive typography.
- **Vanilla JavaScript (ES6+)**:
  - `localStorage` for zero-friction client-side persistence.
  - Native `Intl.NumberFormat` & `Intl.DateTimeFormat` for internationalization.
  - Custom SVG rendering for responsive charts and sparklines.
  - Robust streaming CSV parser and validator.

---

## 📄 License

This project is open source and available under the [MIT License](LICENSE).
