'use strict'

/**
 * Angular template and styles for the web tab. Kept in a separate module so
 * the tab component file stays focused on Electron view lifecycle and
 * navigation logic.
 */
const TEMPLATE = `
<div class="web-tab">
    <div class="toolbar" *ngIf="showAddressBar || isSplit" [class.minimal]="!showAddressBar">
        <ng-container *ngIf="showAddressBar">
            <button class="btn btn-secondary" title="Back" (click)="goBack()"><i class="fas fa-arrow-left"></i></button>
            <button class="btn btn-secondary" title="Forward" (click)="goForward()"><i class="fas fa-arrow-right"></i></button>
            <button class="btn btn-secondary" title="Reload" (click)="reload()"><i class="fas fa-redo"></i></button>
            <button class="btn btn-secondary" title="Find in page (Ctrl+F)" (click)="openFind()"><i class="fas fa-search"></i></button>
            <input
                class="form-control address-bar"
                type="text"
                autocomplete="off"
                [(ngModel)]="addressBarValue"
                (keydown.enter)="navigate()"
                placeholder="Enter address"
            >
        </ng-container>
        <div class="pane-actions" *ngIf="isSplit">
            <button class="btn btn-secondary pane-action" title="Close pane" (click)="closePane()"><i class="fas fa-times"></i></button>
        </div>
    </div>
    <div class="find-bar" *ngIf="findVisible">
        <input
            class="form-control find-input"
            type="text"
            autocomplete="off"
            placeholder="Find in page"
            [ngModel]="findQuery"
            (ngModelChange)="onFindQueryChange($event)"
            (keydown)="onFindKeydown($event)"
        >
        <span class="find-results">{{ findStatus }}</span>
        <button class="btn btn-secondary" title="Previous match (Shift+Enter)" (click)="runFind(false)"><i class="fas fa-chevron-up"></i></button>
        <button class="btn btn-secondary" title="Next match (Enter)" (click)="runFind(true)"><i class="fas fa-chevron-down"></i></button>
        <button class="btn btn-secondary" title="Close search (Esc)" (click)="closeFind()"><i class="fas fa-times"></i></button>
    </div>
    <div class="load-error" *ngIf="loadError">
        <div class="load-error-inner">
            <div>{{ loadError }}</div>
            <ng-container *ngIf="certificateError">
                <div class="load-error-hint">
                    This site's TLS certificate could not be verified. If you trust this resource, edit this
                    profile in <b>Settings &rarr; Profiles</b>, enable <b>Ignore invalid TLS certificates</b>,
                    and press Retry.
                </div>
            </ng-container>
            <div class="load-error-actions">
                <button class="btn btn-primary" (click)="retry()">Retry</button>
                <button class="btn btn-secondary" (click)="close()">Close</button>
            </div>
        </div>
    </div>
    <div class="view-host" [class.split]="isSplit"></div>
</div>
`

const STYLES = `
:host {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
}
.web-tab {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
}
.toolbar {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px;
    flex: 0 0 auto;
}
.toolbar .address-bar {
    flex: 1;
}
.toolbar .pane-actions {
    margin-left: auto;
    display: flex;
    gap: 4px;
}
.toolbar.minimal {
    padding: 0;
}
.toolbar.minimal .pane-action {
    padding: 0 4px;
    border: none;
    background: transparent;
    font-size: 11px;
    line-height: 18px;
    opacity: .4;
}
.toolbar.minimal .pane-action:hover {
    opacity: 1;
}
.find-bar {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 4px 4px;
    flex: 0 0 auto;
}
.find-bar .find-input {
    flex: 0 1 320px;
    min-width: 120px;
}
.find-bar .find-results {
    min-width: 70px;
    text-align: center;
    font-size: 12px;
    opacity: .75;
}
.load-error {
    position: absolute;
    inset: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: rgba(0, 0, 0, .85);
    color: #fff;
    text-align: center;
}
.load-error .load-error-inner {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 480px;
    word-break: break-word;
}
.load-error .load-error-actions {
    display: flex;
    gap: 8px;
    justify-content: center;
}
.load-error .load-error-hint {
    color: #ffd27d;
    line-height: 1.4;
}
.view-host {
    flex: 1;
    min-height: 0;
    outline: none;
}
.view-host.split {
    margin: 5px;
}
`

module.exports = {
    TEMPLATE,
    STYLES,
}
