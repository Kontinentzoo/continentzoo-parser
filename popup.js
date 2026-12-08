let onlineShop = null;
let parsedData = null;

function escapeCsvValue (value) {
    if (value == null) return '';
    const string = value.toString();
    const escaped = string.replace(/"/g, '""');
    return `"${escaped}"`;
}

function downloadCsv (data, filename = 'products.csv') {
    let csv = 'url,name,shop_code,price,rating,count_reviews\n';
    data.forEach(entry => {
        csv += escapeCsvValue(entry.url)
            + ',' + escapeCsvValue(entry.name)
            + ',' + escapeCsvValue(entry.shop_code)
            + ',' + escapeCsvValue(entry.price)
            + ',' + escapeCsvValue(entry.rating)
            + ',' + escapeCsvValue(entry.count_reviews) + `\n`;
    });
    const blob = new Blob([ csv ], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
}

async function uploadData (brand, onlineShop, data) {
    let url = null;
    if (brand === 'brit') {
        url = 'https://admin.xn----9sbv5acgek.xn--p1ai/api/parser/upload';
    }
    else if (brand === 'molina') {
        url = 'https://molina.ru/api/parser/upload';
    }
    if (url) {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                online_shop: onlineShop,
                data: data,
            })
        });
        if (!response.ok) {
            throw new Error(`Ошибка при отправке: ${response.status}`);
        }
        const result = await response.json();
        console.log(result);
    }
}

async function parseOzon (options = {}) {

    function detectBrand (text, exact = false) {
        const value = text?.trim()?.toLowerCase() || '';
        if (exact) {
            if (value === 'molina') return 'molina';
            if (value === 'brit' || value === 'брит') return 'brit';
            return null;
        }

        const hasMolina = /(^|[^a-zа-яё0-9])molina(?=$|[^a-zа-яё0-9])/i.test(value);
        const hasBrit = /(^|[^a-zа-яё0-9])(brit|брит)(?=$|[^a-zа-яё0-9])/i.test(value);
        if (hasMolina === hasBrit) return null;
        return hasMolina ? 'molina' : 'brit';
    }

    function parseProducts () {
        let products = [];
        const seenUrls = new Set();
        document.querySelectorAll('#contentScrollPaginator [data-widget="tileGridDesktop"] .tile-root').forEach(item => {
            const link = item.querySelector('a.tile-clickable-element[href*="/product/"]');
            if (link) {
                const url = link?.href?.split('?')[0];
                if (url && !seenUrls.has(url)) {
                    const name = item.querySelector('a[href*="/product/"] .tsBody500Medium')?.textContent?.trim()
                        || Array.from(item.querySelectorAll('a.tile-clickable-element[href*="/product/"]'))
                            .map(anchor => anchor.textContent?.trim() || '')
                            .sort((a, b) => b.length - a.length)[0]
                        || '';
                    const badgeBrands = new Set(Array.from(item.querySelectorAll('span'))
                        .map(span => detectBrand(span.textContent, true))
                        .filter(Boolean));
                    const brand = badgeBrands.size > 1 ? null
                        : badgeBrands.size === 1 ? [...badgeBrands][0]
                        : detectBrand(name);
                    if (!brand) return;

                    const match = url.match(/-(\d+)\/?$/);
                    const shop_code = match ? match[1] : null;
                    const price = item.querySelector(':scope > div > div > div > span')?.textContent?.replace(/\D/g, '');
                    const rating = item.querySelector(':scope > div > div:nth-last-child(2) > span:nth-of-type(1)')?.textContent?.trim();
                    const count_reviews = item.querySelector(':scope > div > div:nth-last-child(2) > span:nth-of-type(2)')?.textContent?.trim();
                    seenUrls.add(url);
                    products.push({
                        url: url,
                        name: name,
                        shop_code: shop_code,
                        price: price ? parseFloat(price) : null,
                        rating: rating ? parseFloat(rating) : null,
                        count_reviews: count_reviews ? parseFloat(count_reviews) : null,
                        brand: brand,
                    });
                }
            }
        });
        return products;
    }

    const products = parseProducts();
    chrome.runtime.sendMessage({ type: 'progress', countProducts: products.length });

    return products;
}

function parseWildberries (options = {}) {
    function parseProducts () {
        const products = [];
        const seenCodes = new Set();
        document.querySelectorAll('.product-card-list > .product-card').forEach(item => {
            const link = item.querySelector('[data-testid="product-card-link"], .product-card__link');
            if (!link?.href) return;

            const productUrl = new URL(link.href);
            const match = productUrl.pathname.match(/^\/catalog\/(\d+)(?:\/|$)/);
            const shop_code = match?.[1] || item.getAttribute('data-nm-id');
            if (!shop_code || seenCodes.has(shop_code)) return;

            productUrl.search = '';
            productUrl.hash = '';
            const brand = item.querySelector('[data-testid="productBrand"]')?.textContent?.trim();
            const productName = item.querySelector('[data-testid="productName"]')?.textContent?.trim();
            const name = link.getAttribute('aria-label')?.trim()
                || [brand, productName].filter(Boolean).join(' / ');
            const priceText = item.querySelector('[data-testid="product-card-current-price"], .price__lower-price')?.textContent;
            const ratingText = item.querySelector('[data-testid="catalogCardRating"], .address-rate-mini')?.textContent;
            const reviewsText = item.querySelector('[data-testid="catalogCardCommentCount"], .product-card__count')?.textContent;
            const priceDigits = priceText?.replace(/\D/g, '');
            const ratingMatch = ratingText?.replace(',', '.').match(/\d+(?:\.\d+)?/);
            const reviewsDigits = reviewsText?.replace(/\D/g, '');

            seenCodes.add(shop_code);
            products.push({
                url: productUrl.toString(),
                name: name || null,
                shop_code: shop_code,
                price: priceDigits ? Number(priceDigits) : null,
                rating: ratingMatch ? Number(ratingMatch[0]) : null,
                count_reviews: reviewsDigits ? Number(reviewsDigits) : null,
            });
        });
        return products;
    }

    const products = parseProducts();
    chrome.runtime.sendMessage({ type: 'progress', countProducts: products.length });

    return products;
}

function parseMarketYandex (options = {}) {
    function parseCount (value) {
        const match = String(value ?? '').replace(/\s/g, '').match(/^(\d+(?:[.,]\d+)?)([KКMМ])?$/i);
        if (!match) return null;
        const multiplier = /[KК]/i.test(match[2] || '') ? 1000
            : /[MМ]/i.test(match[2] || '') ? 1000000 : 1;
        return Math.round(Number(match[1].replace(',', '.')) * multiplier);
    }

    function parseProducts () {
        const products = [];
        const seenCodes = new Set();
        const expectedBusinessId = new URL(location.href).searchParams.get('businessId');
        document.querySelectorAll('[data-zone-name="productSnippet"], [data-apiary-widget-name="@marketfront/SerpEntity"]').forEach(item => {
            let metadata = {};
            try {
                metadata = JSON.parse(item.getAttribute('data-zone-data') || '{}') || {};
            }
            catch (error) {
                // Use the visible card fields when analytics metadata is unavailable.
            }
            if (expectedBusinessId && metadata.businessId
                && String(metadata.businessId) !== expectedBusinessId) return;

            const link = item.querySelector('a[data-auto="snippet-link"][href], a[data-auto="galleryLink"][href]');
            if (!link?.href) return;

            const productUrl = new URL(link.href);
            const shop_code = productUrl.pathname.match(/\/(\d+)\/?$/)?.[1]
                || String(metadata.oskuId || metadata.marketSku || '');
            if (!shop_code || seenCodes.has(shop_code)) return;

            productUrl.search = '';
            productUrl.hash = '';
            const title = item.querySelector('[data-auto="snippet-title"]');
            const name = title?.getAttribute('title')?.trim()
                || title?.textContent?.trim()
                || metadata.title || null;
            const priceText = item.querySelector('[data-auto="snippet-price-current"]')?.textContent;
            const priceDigits = priceText?.replace(/\D/g, '');
            const ratingText = item.querySelector('.ds-rating__value')?.textContent?.trim();
            const rating = Number(String(metadata.rating?.rating || ratingText || '').replace(',', '.'));
            const reviewsText = item.querySelector('[data-auto="reviews"]')?.textContent || '';
            const reviewsValue = metadata.rating?.gradesCount
                || reviewsText.match(/\(([^)]+)\)/)?.[1];

            seenCodes.add(shop_code);
            products.push({
                url: productUrl.toString(),
                name: name,
                shop_code: shop_code,
                price: priceDigits ? Number(priceDigits) : Number(metadata.price) || null,
                rating: Number.isFinite(rating) && rating > 0 ? rating : null,
                count_reviews: parseCount(reviewsValue),
            });
        });
        return products;
    }

    const products = parseProducts();
    chrome.runtime.sendMessage({ type: 'progress', countProducts: products.length });

    return products;
}

async function parseInit () {
    const [ tab ] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url) {
        alert('Не удалось получить URL активной вкладки');
        return;
    }

    const currentUrl = new URL(tab.url);

    let parseFunc = null;
    if (currentUrl.hostname.indexOf('ozon.ru') !== -1) {
        parseFunc = parseOzon;
        onlineShop = 'ozon.ru';
    }
    else if (currentUrl.hostname.indexOf('wildberries.ru') !== -1) {
        parseFunc = parseWildberries;
        onlineShop = 'wildberries.ru';
    }
    else if (currentUrl.hostname.indexOf('market.yandex.ru') !== -1) {
        parseFunc = parseMarketYandex;
        onlineShop = 'market.yandex.ru';
    }

    try {
        if (parseFunc && onlineShop) {
            document.getElementById('startParse').disabled = true;
            const [ { result } ] = await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                func: parseFunc,
                args: [ {} ]
            });
            console.log("Полученные данные:", result);
            parsedData = result;
            document.getElementById('startParse').disabled = false;
        }
    }
    catch (error) {
        console.error("Ошибка при выполнении скрипта парсинга:", error);
        alert("Ошибка при парсинге страницы");
    }
}


document.getElementById('startParse').addEventListener('click', async () => {
    await parseInit();
});

document.getElementById('downloadCsv').addEventListener('click', async () => {
    if (parsedData) {
        downloadCsv(parsedData);
    }
});

document.getElementById('upload').addEventListener('click', async () => {
    const brand = document.getElementById('brand').value;
    if (parsedData && brand) {
        const data = onlineShop === 'ozon.ru'
            ? parsedData.filter(entry => entry.brand === brand).map(({ brand, ...entry }) => entry)
            : parsedData;
        if (data.length === 0) {
            alert('Нет товаров выбранного бренда для отправки');
            return;
        }
        await uploadData(brand, onlineShop, data);
        alert("Данные успешно отправлены");
    }
});

if (chrome.runtime) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (message.type === 'progress') {
            document.getElementById('countProducts').innerText = message.countProducts ?? '-';
        }
    });
}
