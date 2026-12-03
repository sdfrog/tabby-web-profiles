'use strict'

const { NgModule, CUSTOM_ELEMENTS_SCHEMA } = require('@angular/core')
const { CommonModule } = require('@angular/common')
const { FormsModule } = require('@angular/forms')
const {
    default: TabbyCoreModule,
    ProfileProvider,
    CommandProvider,
    TabContextMenuItemProvider,
    TabRecoveryProvider,
} = require('tabby-core')

const { WebProfileProvider } = require('./profileProvider')
const { WebProfileSettingsComponent } = require('./settingsComponent')
const { WebTabComponent, WebTabRecoveryProvider } = require('./webTab')
const { WebCommandProvider, WebContextMenu } = require('./integrations')

class WebProfilesModule {
}

const providers = [
    { provide: ProfileProvider, useClass: WebProfileProvider, multi: true },
    { provide: CommandProvider, useClass: WebCommandProvider, multi: true },
    { provide: TabContextMenuItemProvider, useClass: WebContextMenu, multi: true },
    { provide: TabRecoveryProvider, useClass: WebTabRecoveryProvider, multi: true },
]

const declarations = [
    WebProfileSettingsComponent,
    WebTabComponent,
]

NgModule({
    imports: [
        CommonModule,
        FormsModule,
        TabbyCoreModule,
    ],
    providers,
    declarations,
    exports: declarations,
    schemas: [
        CUSTOM_ELEMENTS_SCHEMA,
    ],
})(WebProfilesModule)

module.exports = {
    WebProfilesModule,
}
