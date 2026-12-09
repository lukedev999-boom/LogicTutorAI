const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {
    parseQuestions,
    parseCategories,
    computeBankId,
    normalizeImagePath,
    matchesCategorySelections,
    getCategoryLevelCount,
    buildCategoryOptions,
    sanitizeCategorySelections,
    sortIndicesByCategory,
} = require('../assets/js/question-bank');
const sample = fs.readFileSync(path.join(__dirname, '../sampleMd/sample.md'), 'utf8');

test('範例包含全部題型、重要標記、圖片與完整程式碼', () => {
    const bank = parseQuestions(sample);
    assert.equal(bank.length, 5);
    assert.equal(bank[1].correctAnswer, 'AC');
    assert.equal(bank[1].isImportant, true);
    assert.equal(bank[2].isShortAnswer, true);
    assert.match(bank[2].explanation, /第 99 題/);
    assert.equal(bank[3].chineseText, '');
    assert.deepEqual(bank[4].imagePaths, ['images/example.svg']);
});

test('分類與來源獨立成欄位，不混入中文題幹或正確答案', () => {
    const bank = parseQuestions(sample);
    assert.equal(bank[0].category, '基本操作｜題庫載入｜概念與定義');
    assert.equal(bank[0].chineseText, '本工具預設讀取哪個 Markdown 題庫檔案？');
    assert.equal(bank[0].correctAnswer, 'A');
    assert.match(bank[0].source, /^- 範例題庫甲：第 1 題\n- 範例題庫乙：第 4 題$/);
    assert.doesNotMatch(bank[0].explanation, /範例題庫/);
    assert.match(bank[1].source, /已依題幹裁定/);
    assert.equal(bank[2].source, '範例題庫乙：第 9 題');
    assert.equal(bank[3].category, null);
    assert.equal(bank[3].source, null);
});

test('補上或修改來源與分類不影響題庫識別與作答進度', () => {
    const id = computeBankId(parseQuestions(sample));
    const withoutMeta = sample
        .replace(/\*\*分類：\*\*[^\n]*\n\n/g, '')
        .replace(/\*\*來源[：:]?\*\*\n[\s\S]*?(?=\n\*\*題目解析)/g, '');
    const stripped = parseQuestions(withoutMeta);
    assert.ok(stripped.every((q) => q.source === null && q.category === null));
    assert.equal(computeBankId(stripped), id);
    assert.equal(
        computeBankId(parseQuestions(sample.replace('範例題庫甲：第 1 題', '範例題庫丙：第 3 題'))),
        id,
    );
});

test('Windows 換行、ASCII 欄位冒號與縮排選項', () => {
    const changed = sample
        .replaceAll('：', ':')
        .replaceAll('- A.', '  - A.')
        .replaceAll('\n', '\r\n');
    assert.deepEqual(
        parseQuestions(changed).map((q) => q.correctAnswer),
        ['A', 'AC', '', 'B', 'C'],
    );
});

test('無效答案與缺少必要欄位會回報題號', () => {
    assert.throws(
        () => parseQuestions(sample.replace('**正確答案：A**', '**正確答案：F**')),
        /第 1 題/,
    );
    assert.throws(() => parseQuestions(sample.replace('**English:**', '**Unknown:**')), /第 1 題/);
});

test('Markdown 表格與行內欄位示範不截斷解析', () => {
    const bank = parseQuestions(
        sample.replace('A 與 C 都在瀏覽器本機完成。', '行內 **正確答案：B** 不是欄位。'),
    );
    assert.match(bank[1].explanation, /行內 \*\*正確答案：B\*\*/);
    assert.match(bank[1].explanation, /\|/);
});

test('同題號但不同題幹或答案不共用進度', () => {
    const bank = parseQuestions(sample);
    assert.equal(computeBankId(bank), computeBankId(parseQuestions(sample)));
    assert.notEqual(
        computeBankId(bank),
        computeBankId(parseQuestions(sample.replace('**正確答案：A**', '**正確答案：B**'))),
    );
    assert.notEqual(
        computeBankId(bank),
        computeBankId(parseQuestions(sample.replace('Which file', 'What file'))),
    );
});

test('圖片路徑可部署於子目錄並拒絕主動內容協定', () => {
    assert.equal(normalizeImagePath('../images/2026/q1.png'), 'images/2026/q1.png');
    assert.equal(normalizeImagePath('q1.png'), 'images/q1.png');
    assert.equal(normalizeImagePath('javascript:alert(1)'), '');
    assert.equal(normalizeImagePath('data:text/html,test'), '');
    assert.equal(normalizeImagePath('https://example.com/q.png'), 'https://example.com/q.png');
});

test('儲存被封鎖時仍可作答與重設', () => {
    const context = vm.createContext({
        window: {
            get localStorage() {
                throw new Error('blocked');
            },
        },
        console: { warn() {} },
    });
    vm.runInContext(
        fs.readFileSync(path.join(__dirname, '../assets/js/storage.js'), 'utf8'),
        context,
    );
    assert.equal(vm.runInContext("storage.setItem('a', 3); storage.getItem('a')", context), '3');
    assert.equal(vm.runInContext("storage.removeItem('a'); storage.getItem('a')", context), null);
});

test('手寫 JavaScript 均可解析', () => {
    for (const folder of ['assets/js', 'tools']) {
        for (const name of fs.readdirSync(path.join(__dirname, '..', folder))) {
            if (name.endsWith('.js'))
                new vm.Script(fs.readFileSync(path.join(__dirname, '..', folder, name), 'utf8'), {
                    filename: name,
                });
        }
    }
});

test('分類以「｜」或「|」拆成標籤，去除空白與重複', () => {
    assert.deepEqual(parseCategories('M14 Web應用｜XSS｜手法辨識'), [
        'M14 Web應用',
        'XSS',
        '手法辨識',
    ]);
    assert.deepEqual(parseCategories(' A | B |  | A '), ['A', 'B']);
    assert.deepEqual(parseCategories('基本操作'), ['基本操作']);
    assert.deepEqual(parseCategories(undefined), []);
    const bank = parseQuestions(sample);
    assert.deepEqual(bank[0].categories, ['基本操作', '題庫載入', '概念與定義']);
    assert.equal(bank[0].category, '基本操作｜題庫載入｜概念與定義');
    assert.deepEqual(bank[1].categories, ['基本操作', 'AI 功能']);
    assert.deepEqual(bank[3].categories, []);
});

test('修改分類標籤不影響題庫識別', () => {
    const id = computeBankId(parseQuestions(sample));
    assert.equal(computeBankId(parseQuestions(sample.replace('題庫載入', '載入題庫'))), id);
});

const categoryBank = [
    ['M10 阻斷服務', 'DDoS', '手法辨識'],
    ['M02 足跡偵察', 'DNS與WHOIS', '工具辨識'],
    ['M10 阻斷服務', 'DoS防禦', '防禦與對策'],
    [],
    ['M02 足跡偵察', 'DNS與WHOIS', '手法辨識'],
].map((categories, index) => ({ number: index + 1, categories }));

test('分類選項依題庫動態產生，下一層只列上層選項底下的標籤', () => {
    assert.equal(getCategoryLevelCount(categoryBank), 3);
    const all = buildCategoryOptions(categoryBank, []);
    assert.deepEqual(all[0], [
        { value: 'M02 足跡偵察', count: 2 },
        { value: 'M10 阻斷服務', count: 2 },
    ]);
    const m10 = buildCategoryOptions(categoryBank, ['M10 阻斷服務']);
    assert.deepEqual(
        m10[1].map((o) => o.value),
        ['DDoS', 'DoS防禦'],
    );
    assert.deepEqual(
        m10[2].map((o) => o.value),
        ['手法辨識', '防禦與對策'],
    );
    assert.deepEqual(buildCategoryOptions([{ number: 1 }], []), []);
});

test('分類篩選逐層比對，空字串代表不限', () => {
    const picked = (selections) =>
        categoryBank.filter((q) => matchesCategorySelections(q, selections)).map((q) => q.number);
    assert.deepEqual(picked([]), [1, 2, 3, 4, 5]);
    assert.deepEqual(picked(['M10 阻斷服務']), [1, 3]);
    assert.deepEqual(picked(['', '', '手法辨識']), [1, 5]);
    assert.deepEqual(picked(['M02 足跡偵察', 'DNS與WHOIS', '工具辨識']), [2]);
});

test('換題庫後移除不存在的已存分類，改選上層時不屬於它的下層選擇被清除', () => {
    assert.deepEqual(sanitizeCategorySelections(categoryBank, ['M10 阻斷服務', 'DDoS', '']), [
        'M10 阻斷服務',
        'DDoS',
        '',
    ]);
    assert.deepEqual(sanitizeCategorySelections(categoryBank, ['M99', '', '手法辨識']), [
        '',
        '',
        '手法辨識',
    ]);
    assert.deepEqual(
        sanitizeCategorySelections(categoryBank, ['M02 足跡偵察', 'DDoS', '手法辨識']),
        ['M02 足跡偵察', '', '手法辨識'],
    );
    assert.deepEqual(sanitizeCategorySelections(categoryBank, 'bad'), ['', '', '']);
    assert.deepEqual(sanitizeCategorySelections([{ number: 1 }], ['x']), []);
});

test('依分類排序：逐層比較，同分類維持題號順序，無分類排最後', () => {
    assert.deepEqual(sortIndicesByCategory(categoryBank), [1, 4, 0, 2, 3]);
    const numeric = ['M10 x', 'M2 x', 'M1 x'].map((tag, i) => ({
        number: i + 1,
        categories: [tag],
    }));
    assert.deepEqual(sortIndicesByCategory(numeric), [2, 1, 0]);
});
