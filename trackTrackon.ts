import { chromium } from 'playwright';
import * as fs from 'fs';
import * as path from 'path';

interface TrackingEvent {
    date: string;
    transactionNumber: string;
    location: string;
    event: string;
}

interface ShipmentRecord {
    courier: string;
    awb: string;
    lastChecked: string;
    latestEvent: string;
    events: TrackingEvent[];
}

const JSON_FILE = path.join(process.cwd(), 'tracking-results.json');
const CSV_FILE = path.join(process.cwd(), 'tracking-results.csv');

function saveToJson(record: ShipmentRecord) {
    let db: Record<string, ShipmentRecord> = {};

    if (fs.existsSync(JSON_FILE)) {
        try {
            db = JSON.parse(fs.readFileSync(JSON_FILE, 'utf-8'));
        } catch {
            db = {};
        }
    }

    db[record.awb] = record;
    fs.writeFileSync(JSON_FILE, JSON.stringify(db, null, 2), 'utf-8');
    console.log(`\nSaved JSON -> ${JSON_FILE}`);
}

function saveToCsv(record: ShipmentRecord) {
    const header = 'AWB,Courier,Date,Transaction Number,Location,Event\n';
    const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;

    const lines = record.events.map((e) =>
        [
            escapeCsv(record.awb),
            escapeCsv(record.courier),
            escapeCsv(e.date),
            escapeCsv(e.transactionNumber),
            escapeCsv(e.location),
            escapeCsv(e.event),
        ].join(',')
    );

    // Create file with header if it doesn't exist; otherwise overwrite with fresh snapshot
    fs.writeFileSync(CSV_FILE, header + lines.join('\n') + '\n', 'utf-8');
    console.log(`Saved CSV  -> ${CSV_FILE}`);
}

async function trackTrackon(awbNumber: string): Promise<TrackingEvent[]> {
    const browser = await chromium.launch({
        headless: true,
        args: ['--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage'],
    });

    const context = await browser.newContext({
        userAgent:
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    });
    const page = await context.newPage();

    try {
        await page.goto('https://www.trackon.in/courier-tracking', {
            waitUntil: 'domcontentloaded',
            timeout: 30000,
        });

        const awbInput = page.locator('input[name="awbSingleTrackingId"]');
        await awbInput.fill(awbNumber.trim());

        const form = awbInput.locator('xpath=ancestor::form');
        const submitBtn = form.locator('button[type="submit"], button:has-text("Track")').first();
        await submitBtn.click();

        const table = page.locator('table').first();
        await table.waitFor({ state: 'visible', timeout: 15000 });

        const rows = table.locator('tbody tr');
        const rowCount = await rows.count();
        const events: TrackingEvent[] = [];

        for (let i = 0; i < rowCount; i++) {
            const cells = await rows.nth(i).locator('td').allInnerTexts();
            if (cells.length >= 4) {
                events.push({
                    date: cells[0].trim(),
                    transactionNumber: cells[1].trim(),
                    location: cells[2].trim(),
                    event: cells[3].trim(),
                });
            }
        }

        // 1. Print to console
        console.log(`\n--- Tracking Results for AWB: ${awbNumber} ---`);
        console.table(events);

        // 2. Save to JSON and CSV
        const record: ShipmentRecord = {
            courier: 'Trackon',
            awb: awbNumber,
            lastChecked: new Date().toISOString(),
            latestEvent: events[0]?.event ?? 'Unknown',
            events,
        };

        saveToJson(record);
        saveToCsv(record);

        return events;
    } finally {
        await browser.close();
    }
}

trackTrackon('100479324533');