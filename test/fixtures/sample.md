---
title: DocReader 範例文件
author: 測試
---

# DocReader 範例文件

這是一份用來測試DocReader的Markdown文件，裡面混了English和中文，還有100%的數字。
這一行和上一行之間是單純換行，
中文之間不應該多出空白。

## 文字樣式

**粗體**、*斜體*、~~刪除線~~、`行內程式碼`，還有中文**English**混排與<kbd>Ctrl</kbd> + <kbd>O</kbd>。

自動連結：https://example.com

> 引用區塊：好的排版讓文件更容易閱讀。
>
> 第二段引用。

## 清單

- 第一項
- 第二項
  - 巢狀項目
- 第三項

1. 步驟一
2. 步驟二

- [x] 已完成的工作
- [ ] 還沒完成的工作

## 表格

| 功能 | 說明 | 狀態 |
|:---|:---|:---:|
| Markdown | 自動排版成網頁樣式 | ✅ |
| PDF | 內建檢視器 | ✅ |
| HTML | 安全沙盒顯示 | ✅ |

## 程式碼

```js
// 計算費氏數列
function fib(n) {
  return n < 2 ? n : fib(n - 1) + fib(n - 2);
}
console.log(fib(10));
```

```python
def hello(name: str) -> str:
    return f"Hello, {name}"
```

## 圖片

![示意圖](img/示意圖.png)

## 連結

- [另一份 PDF](sample.pdf)
- [HTML 頁面](html/page.html)
- [回到文字樣式](#文字樣式)
- [Electron 官網](https://www.electronjs.org/)

## 安全測試

<script>window.__mdScriptRan = true;</script>
<img src="img/不存在.png" onerror="window.__mdOnerrorRan = true" alt="壞掉的圖片">

## 註腳

這句話有一個註腳[^1]。

[^1]: 這是註腳的內容。

## 重複標題

### 小節

### 小節

## 結尾

最後一段文字，用來測試捲動到底部時目錄的標示。
