# Установка A.R.I.A. 3.0.0 Stable

Плагин Asemic Lab для Codex. A.R.I.A. помогает восстановить задачу после перерыва, спланировать изменения, проверить результат и показать, какие решения ещё должен принять владелец. Сервера и внешней базы данных не требуется.

[На главную](README.ru.md) · [English](INSTALL.md)

## Установка из GitHub

Нужны Git, Node.js 20.12+ и Codex CLI с командами plugin. Для первой установки выполните в профиле, который использует Codex App.

```powershell
codex plugin marketplace add https://github.com/asemiclab/A.R.I.A..git --ref v3.0.0
codex plugin add aria@aria-dev
codex plugin list
```

Для обновления закреплённой версии сохраните текущий адрес и ревизию источника aria-dev, резервную копию config.toml и привязок aria-projects в каталоге Codex. Если aria-dev указывает на предыдущий выпуск этого плагина, выполните `codex plugin marketplace remove aria-dev` перед командами выше. Убедитесь, что aria@aria-dev включён и имеет версию 3.0.0. Откройте новый чат и проверьте обработчики. Для отката повторите смену источника со старой ревизией. Записи проекта остаются в рабочем репозитории.

## Установка из ZIP

Скачайте именно `aria-3.0.0.zip` из релиза. Готовый пакет доступен [на GitHub](https://github.com/asemiclab/A.R.I.A./releases/tag/v3.0.0). Автоматический архив с исходниками содержит другой набор файлов.

```powershell
$expected = '085fcb9d3a4d6f88e2e81659e66fdfec80908afc9574bc2373f4a63fa978bf6d'
if ((Get-FileHash ./aria-3.0.0.zip -Algorithm SHA256).Hash -ne $expected) { throw 'Проверка SHA-256 не пройдена' }
```

Продолжайте только при совпадении хеша. Распакуйте поставку в отдельную постоянную папку, например X:/Tools/aria-3. В ней должны находиться LICENSE и скрытые каталоги манифестов. Чтобы не менять рабочий источник aria-dev, выполните пример в отдельном терминале с новым профилем.

```powershell
$env:CODEX_HOME = Join-Path $HOME '.codex-aria3-trial'
codex plugin marketplace add X:/Tools/aria-3
codex plugin add aria@aria-dev
codex plugin list
```

Переменная задаётся только для текущего процесса и его потомков. Профиль без входа может потребовать отдельной авторизации. Не копируйте файлы учётных данных. Проверьте версию и каталог установленной копии. Для отката закройте тестовый терминал и используйте исходный профиль. Плагин не перезаписывает историю предыдущей версии.

## Первый запуск

Проверьте команды обработчиков в настройках Codex, прежде чем им доверять. SessionStart читает сводку из Git-проекта, UserPromptSubmit распознаёт один вложенный проект в обратных кавычках и может предложить навык. Для передачи в дочерний чат нужен PreToolUse и отдельная [привязка](skills/using-aria/references/project-memory.md). После обновления откройте новый родительский чат. Подключение только к репозиторию без записей не создаёт память.

![Как работает память A.R.I.A. Сохраните этап работы, измените входной файл и сверьте статус в новом чате.](examples/aria-memory-ru.png)

Откройте проект с сохранённой задачей и спросите «На чём остановились? Ничего не меняй». Сверьте статус и файлы перед продолжением. Для проверки пустого проекта в PowerShell используйте путь из установленного плагина.

```powershell
$codexHome = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
$plugin = Join-Path $codexHome 'plugins/cache/aria-dev/aria/3.0.0'
node "$plugin/skills/using-aria/scripts/memory.mjs" context
node "$plugin/skills/verification-before-completion/scripts/acceptance.mjs" --help
```

## От идеи до решения

| Задача | Навыки |
|---|---|
| Уточнить границы, составить и выполнить план | brainstorming, writing-plans, executing-plans |
| Найти сбой, проверить исправление и готовность | systematic-debugging, test-driven-development, verification-before-completion |
| Получить и проверить замечания | requesting-code-review, receiving-code-review |
| Разделить работу и сохранить изменения | subagent-driven-development, dispatching-parallel-agents, using-git-worktrees, finishing-a-development-branch |
| Восстановить контекст, разобрать сессию, добавить навык | using-aria, diagnosing-aria, writing-skills |

[Команды маршрутизации, плана и диагностики](skills/using-aria/references/guide.md) · [Решения, ограничения и история](skills/using-aria/references/project-memory.md) · [Запускаемый пример проверяемой приёмки](skills/verification-before-completion/references/acceptance.md).

## Данные и права

Локальные записи решений и этапов находятся в docs/aria/memory внутри рабочего проекта. Они могут содержать имя пользователя и идентификаторы сеанса. Проверьте их перед публикацией. Состояние приёмки хранится в .aria/acceptance. До выполнения проверки прочитайте команды контракта, поскольку они запускаются с правами текущего пользователя. Независимое ревью передаёт внешнему клиенту перечисленные исходники, измерения и замечания. Проверьте объём и разрешение владельца. Техническая готовность не даёт разрешения на выпуск.

## Границы поставки

Основной клиент — Codex. Манифест Claude Code предусмотрен для проверки совместимости. Живая приёмка других клиентов в этой версии не заявлена. Для повторения сборки используйте чистый клон **тега `v3.0.0`**, PowerShell 7.2+ и `pwsh -NoProfile -File scripts/package-local.ps1`. Ветка `main` содержит дополнительное демо и обновлённый README, который входит в сборку. Пакет не содержит испытательные сценарии и инструменты сборки.

© 2026 Asemic Lab. [Apache License 2.0](LICENSE) · [NOTICE](NOTICE).
